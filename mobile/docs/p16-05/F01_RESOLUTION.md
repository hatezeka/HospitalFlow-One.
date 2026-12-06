# F-01 resolution (MOB-CARE-03)

## Finding (P16.04)

P07 publishes generic workflow-request operations that require the same codes a patient holds for self-service: `createWorkflowRequest` requires `workflow.request.create`, and `listWorkflowRequests` requires `workflow.request.read.self`.

The P16.03 rule was "a workspace is visible when any of its operations is presentable". Under that rule, a patient holding the full self-service code set was offered the professional **Workflow** workspace in the chooser.

P16.04 recorded this as F-01 with a test that pinned the behaviour, and did not correct it.

## Correction (P16.05)

The correction is in `src/navigation/workspace-catalog.ts`. It uses operation metadata only, and contains no role names or hardcoded codes.

1. `PATIENT_SELF_SERVICE_CODES` is **derived from the generated contract**: it is every code required by an operation of the patient workspace (`/patients/me*`). With P07 that gives:
   - `identity.membership.read.self`
   - `workflow.request.create`
   - `encounter.history.read.self`
   - `workflow.request.read.self`
   - `patient.contact.manage.self`
2. `canEnterWorkspace(permissions, id)`:
   - `null` permissions → `false` (fail closed);
   - patient-self-service audience → unchanged (any presentable operation);
   - **professional** audience → there must be an operation that is presentable **and** satisfied by the member's codes **with the patient self-service codes removed**.
3. **Route gating, not only tile visibility:**
   - `/` redirects a member whose only workspace is the patient one to `/patient`.
   - The `/workspace/[area]`, `/nursing/*` and patient routes check entry with the same function before mounting any data hook.
   - A deep link to a workspace the member cannot enter shows `AccessDenied` and starts no request.

## Consequences

| Identity | Before (P16.04) | After (P16.05) |
|---|---|---|
| Patient only (full self-service set) | Chooser at `/` with Patient **and Workflow** | Redirect to `/patient`; Workflow hidden and its deep link denied |
| Nurse (`encounter.read.assigned`, `workflow.task.*`, `nursing.*` …) | Nursing, Care records, Workflow | unchanged |
| Patient and nurse in the same hospital | Patient, Nursing, Workflow … | unchanged — both kinds are shown |
| Professional whose **only** codes are shared with patient self-service | Workflow shown | **hidden (fail closed)**. P07 has no audience metadata that could distinguish this member. Documented limitation; to be lifted when the contract publishes audience metadata. |
| Administrative or unknown codes only | no clinical workspace | unchanged; an unknown code grants nothing |

The backend still authorizes every request. This decides presentation and routing only.

## Tests

| Test | File |
|---|---|
| 6 F-01 tests ("F-01 correction (P16.05, MOB-CARE-03)"): derivation from the contract; patient-only; professional kept; multi-context; shared-codes-only professional fails closed; administrative/unknown codes | `src/navigation/workspace-catalog.test.ts` |
| "F-01 resolved (P16.05)": the full patient set no longer unlocks Workflow; a Workflow deep link is denied with no workflow request | `src/features/patient/patient-scenarios.test.tsx` |
| Patient-only identity denied on `/nursing`, a task, the patients list and a review, with no nursing request | `src/features/nursing/nursing-scenarios.test.tsx` (A) |
| Web, Chromium: patient-only redirect to `/patient` with no Workflow tile; `/nursing` deep link denied with no nursing request | `web-verification-results.json` |

### Replaced P16.04 tests (behaviour deliberately changed)

| P16.04 test (removed) | Replacement |
|---|---|
| `patient-scenarios` › A › "finding F-01: the full patient code set also unlocks the generic workflow request operations (P07), so the chooser is shown" | the two "F-01 resolved (P16.05)" tests above |
| `patient-units` › patient home target › "is / for patient-only members and without patient access, /patient otherwise" | "is /patient with patient access (patient-only or multi-context) and / without it" |

Two further P16.04 tests keep their names; only their expectations changed:

- the patient-only landing test now expects `/patient` and **one** profile read. Before, the inline dashboard at `/` also rendered beneath `/patient`, causing a duplicate read.
- the malformed-id test now expects the dashboard at `/patient`.

`navigation.test.tsx` used the Nursing *shell* as an example of a generic shell. The Nursing shell is replaced, so the example now uses Care records; it changes only identifiers and paths.

The web scripts from P16.03 and P16.04 were re-run with 1 and 3 adapted checks. See [TEST_EVIDENCE.md](TEST_EVIDENCE.md#web-regression).
