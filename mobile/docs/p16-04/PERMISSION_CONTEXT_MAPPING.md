# Permission and hospital-context mapping

Presentation decisions use the P16.03 `canPresentOperation` against the
OpenAPI `x-authorization` requirement of each operation (deny by default,
unknown codes never grant). The server enforces; the client only hides.

| Concern key | Operation | Codes (ALL) |
|---|---|---|
| profile, encounters, location, careTeam | 1, 4, 5, 6 | identity.membership.read.self |
| contactRead, contactUpdate | 2, 3 | identity.membership.read.self, patient.contact.manage.self |
| history | 7 | identity.membership.read.self, encounter.history.read.self |
| requests, requestDetail, progress | 8, 9, 10 | identity.membership.read.self, workflow.request.read.self |
| createAssistance | 11 | identity.membership.read.self, workflow.request.create |

Hospital context: every call carries the verified `X-Hospital-Id` of the
`ready` session; a hospital switch remounts the patient stack and discards
late answers (scenario H, rendered test with a held response).

Extension points (never operations): appointments
(`appointment.booking.read.self` / `.create.self`, P16.06), cleaning
(`cleaning.request.create.self` / `.read.self`, P16.06), nutrition
(`nutrition.request.create.self`, P16.08).

## Finding F-01 (contract fact, not changed here)

`workflow.request.read.self` and `workflow.request.create` also satisfy the
generic `listWorkflowRequests`, `readWorkflowRequest` and
`createWorkflowRequest` operations (`/workflow/requests*`). A member with the
full patient code set therefore also sees the P16.03 "Work tasks" workspace
(a P16.06 shell) and gets the chooser at `/`, with "My services" opening
`/patient`. The P16.03 workspace classification was intentionally not
changed in P16.04; P16.06 should decide whether self-scope request codes
should open the professional workflow workspace. Evidence: scenario test
"finding F-01" and the web run.
