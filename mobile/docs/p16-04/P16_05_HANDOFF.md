# P16.04 → P16.05 handoff

P16.05 must not start without explicit authorization. This lists what it can
rely on and what remains open.

## Available to reuse

* `useApiResource`, `pageFailure`, `ResourceStates` — single-resource
  loading / not-found / error / refresh pattern on the typed client.
* `useCursorPagination` + `CollectionList` with structured failures
  (`PatientPageError` pattern) and server-side status filters.
* The gating pattern: frame component checks the operation; data hooks live
  only in children rendered inside the authorized frame.
* `createPatientBackend` (`src/test-utils/patient-backend.ts`, MOCK): fake
  `fetch` behind the REAL client, fault injection per call; extend it with
  professional operations rather than mocking the client.
* `patient-presentation.ts` lifecycle labels with neutral "unknown".
* `host-policy.ts` for any new configured URL.

## Open items

1. Finding F-01: self-scope request codes also unlock `/workflow/requests*`
   and thus the professional "Work tasks" workspace (P16.06 decision).
2. Hospital display name and IANA time zone are still not published; times
   are device time, labelled.
3. Location names (unit / room / bed) are not published; only references.
4. Albanian date formatting depends on the platform `Intl` data (Chromium
   renders e.g. "2026 M11 30"); P16.02 formatter, not changed here.
5. No real-backend, real-Supabase, device, simulator or assistive-technology
   validation exists for P16.04.
6. P11 contract not published; when it is, re-run `contracts:sync`,
   `api:generate`, and the patient contract tests.
7. Appointments and cleaning (P16.06) and nutrition (P16.08) are extension
   points only.
