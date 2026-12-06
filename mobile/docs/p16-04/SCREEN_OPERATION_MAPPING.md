# Screen → operation mapping

| Screen (route) | Operations | Required to open | States handled |
|---|---|---|---|
| Home (`/` patient-only, `/patient`) | 1; then 4; per single encounter 5, 6; 8 (OPEN, limit 5) | profile (1) | loading, no verified record (404) → notice and NO further call, no encounter → empty state and no help action, one encounter → card + help + location + care team, several → list (none chosen silently), error + retry; extension points listed as planned |
| Profile (`/patient/profile`) | 1, 2, 3 | profile (1); contact section only with 2 | four identities kept apart; contact view / edit; no-change; client validation; version conflict (draft kept, stored value reloaded); unknown outcome (save locked until verified); definite failure; saved |
| Encounter (`/patient/encounter/[id]`) | 4, 5, 6 | encounters (4) | id must be a UUID and in the CURRENT list, else "not available"; no location (404) is its own state |
| Assistance (`/patient/assistance`) | 4, 11 | createAssistance (11) | no current encounter; one encounter auto-chosen, several → required choice; description counter in code points; not-triage notice; submitting; confirmed ("recorded", not "accepted"); unknown outcome (locked, explicit same-key re-send or check requests); idempotency conflict (start over); definite failure (retry with same key for same payload) |
| Requests (`/patient/requests`) | 8 | requests (8) | status filter (server-side), cursor pages with explicit "load more", refresh, empty, error + retry |
| Progress (`/patient/requests/[id]`) | 10, fallback 9 | requestDetail (9) | counters exactly as reported, zero rows hidden, verifications / escalations only when present, no estimate, refresh; 404 progress → basic view; unknown id → "not available"; unknown status → "unknown" |
| History (`/patient/history`) | 7 | history (7) | not-a-medical-record notice, status filter, cursor pages, empty, error + retry |
