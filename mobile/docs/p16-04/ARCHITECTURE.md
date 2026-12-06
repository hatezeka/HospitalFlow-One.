# P16.04 architecture

## Modules (`src/features/patient/`)

| Module | Responsibility |
|---|---|
| `patient-contracts.ts` | Runtime validators and projectors for every success body; field rules (telephone, e-mail, description) copied from the OpenAPI schema; `PATIENT_OPERATIONS` (screen concern → operation id). |
| `patient-api.ts` | `createPatientApi(call)` / `usePatientApi()`: one function per operation through `useHospitalApi()` (P16.03). Page loaders throw `PatientPageError` so `useCursorPagination` keeps the structured failure. |
| `patient-state.ts` | `useApiResource` (loading / ready{refreshing} / notFound / error, derived — no state set inside effects), `pageFailure`, `useAssistanceSubmission` (one Idempotency-Key per logical request). |
| `patient-presentation.ts` | Status / type / duty labels from the P16.02 lifecycle maps; unknown values → neutral "unknown"; `shortRef` (last 8 hex digits, a reference, never a name); time in the hospital zone when published, otherwise device time labelled as such. |
| `patient-extensions.ts` | Appointments, cleaning (P16.06) and nutrition (P16.08) as listed, non-navigable extension points, shown only with a related self code. |
| `use-patient-nav.ts` | Route callbacks for the screens; `patientHomePath`. |
| `screens/*` | Home, profile + contact, encounter, assistance, requests + progress, history; `PatientShared.tsx` holds the frame (`PatientScreen`), resource states, encounter card, location, care team, request row. |

Only P16.02 components are used (InfoCard, DetailList, ListRow,
CollectionList, FilterChips, RadioGroup, TextField, MultilineField,
NotificationBanner, InlineMessage, OperationFeedback, StatusBadge,
EmptyState/LoadingState/ErrorState, buttons with the press guard). No new
visual system.

## Routes (`src/app/(app)/patient/`)

`/patient` (home), `/patient/profile`, `/patient/assistance`,
`/patient/requests`, `/patient/requests/[requestId]`,
`/patient/encounter/[encounterId]`, `/patient/history`.

* `(app)/index.tsx`: a member whose ONLY visible workspace is the patient one
  sees the patient dashboard at `/` (no redirect, so deep-link resume is not
  raced). Everyone else gets the P16.03 chooser; "My services" opens `/patient`.
* `(app)/workspace/[area].tsx`: `patient` redirects to `/patient`.
* `isResumablePath` accepts the fixed patient paths and exactly one UUID
  segment under `requests/` or `encounter/`; anything else is not remembered.

## Gating

`PatientScreen` renders nothing until the session is `ready`, and renders the
P16.03 `AccessDenied` (no data request) when the workspace or the screen's
operation is not presentable. **Every data hook lives in a child rendered
inside the authorized frame**, so a denied screen makes no request (a defect
found by scenario G and fixed). The server remains the authority.

## State lifetime

All patient data lives in React component memory. The `(app)` stack is keyed
by the P16.03 context key, so hospital switch, sign-out and revocation
unmount every patient screen; `useHospitalApi` reports late answers from a
previous context as `aborted` and they are dropped. Nothing is written to
SecureStore, AsyncStorage, `localStorage` or preferences.
