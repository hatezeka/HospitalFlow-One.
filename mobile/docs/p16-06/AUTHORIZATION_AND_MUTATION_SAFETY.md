# Authorization and mutation safety

## Authorization (presentation only — PostgreSQL decides)

- **Source of truth for visibility.** It comes from each operation's generated `x-authorization` (ALL/ANY) and, where one operation serves several perspectives, from the backend's published perspective tables (`appointment-management-api.md`, `cleaning-management-api.md`). It is implemented in `src/features/ops/ops-access.ts`.
- **No role labels.** `RECEPTIONIST`, `CLEANER`, `CLEANING_SUPERVISOR` and `HOSPITAL_ADMIN` are never read on the client. Staff role, department assignment and patient link are verified by the server on every request.
- **Separate contexts.** Patient, Nurse, Doctor, Reception, Cleaner, Supervisor and Administrator are independent perspectives. One identity may legitimately hold several and sees each one; none implies another. Specifically:
  - supervisor context does not imply checklist administration;
  - a self code does not unlock a reception command.
- **F-01 / F-02 are preserved.** Workspace entry and presentation use `canPresentOperation` / `satisfiesRequirements` unchanged. Appointments and Cleaning are `shared` workspaces: patients and professionals enter them, and an administrator without domain codes does not.
- **Denied screens make no requests.** `OpsScreen` checks access before mounting any data hook, so a denied screen or deep link starts **zero** protected requests. An unknown `perspective` parameter is denied. (The render test `ops-ui.test.tsx` M exists; its execution is PENDING.)
- **Hospital isolation.**
  - Every request carries `X-Hospital-Id` from the session, and `useHospitalApi` drops answers from an earlier context generation.
  - Switching hospital or signing out clears the session state; the hospital metadata is reloaded for the new hospital.
  - Revocation (403 / `PERMISSION_DENIED`) goes through the central handler.
- **No persistence of protected records.** There is no `localStorage`, `AsyncStorage`, `SecureStore` or preference write in the new code. Only resumable route *paths* are kept, as in earlier packages (`route-targets.ts`).
- **No legacy access.** `public.kerkesat_pastrimit` is not used and there is no direct Supabase table access.
- **Privacy.** Workers and supervisors see location, category, checklist and evidence only; no diagnosis or clinical record. The reception lookup needs the exact record code and shows the minimal published projection.

## Mutation safety

| Rule | Implementation | Evidence |
|---|---|---|
| Native `Idempotency-Key` on every command | `useIdempotentCommand`: the key is generated once per logical action | scenario N: every command carries the key and reads carry none |
| Same key for the same unresolved action | `sameAppointmentAction` / `sameCleaningAction`: the key is reused only when **every** field is equal; any change makes a new action | scenario N: lost response → re-send with the same key and body → one booking with the same id |
| Expected versions and revisions | booking `version`; task and request versions; `calendarRevision` (bigint text); schedule revision | scenario D: stale version and stale revision refused; the refreshed one is accepted |
| No automatic retry of unsafe mutations | `CommandRunner` shows **unknown outcome** and offers "check status" (an authoritative read) and an explicit re-send with the same key | scenario N; `U` |
| Duplicate-interaction prevention | the button is disabled while pending; one action is in flight per runner | — |
| Draft preservation | forms keep their input on conflict or failure; `LocalMomentInput` is controlled | scenario D (calendar revision) |
| Failed reschedule ≠ cancellation | one atomic command; on failure the original booking is shown unchanged | scenario D |
| No business shortcuts on the client | no optimistic state transitions; every state comes from the server answer or a re-read | — |
| No self-approval | `offeredTaskCommands` excludes the inspected person's own work; the server enforces the same rule | scenario H; `U` |

Not claimed: real PostgreSQL concurrency, row locking or transactional guarantees. The synthetic backend models the published *contract*, not the database engine.
