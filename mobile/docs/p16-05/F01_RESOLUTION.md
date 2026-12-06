# F-01 resolution and F-02 entry rule (MOB-CARE-03)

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

The web scripts from P16.03 and P16.04 were re-run; see the adapted-check list at the end of this file and [TEST_EVIDENCE.md](TEST_EVIDENCE.md#web-regression).

## F-02: Nurse and Doctor share their own-context code (found during the P11 sync)

### Finding

In P11 the own-context reads of both professions require only `encounter.read.assigned`:

- `readOwnNursingContext` (`/nursing/me`): ALL(encounter.read.assigned);
- `readOwnDoctorContext` (`/doctors/me`): ALL(encounter.read.assigned).

The staff role that distinguishes a nurse from a doctor is checked by the server and is not expressed in permission codes. Under the F-01 rule alone ("some presentable professional operation"), **every nurse would be offered the Doctor workspace and every doctor the Nursing workspace**. Each would then see an error from the server. This is a presentation defect, not a security hole: the server still refuses.

### Correction

- `WorkspaceDescriptor.entryFeature` (`workspace-catalog.ts`) names the P16.01 `FEATURE_REGISTRY` entry for the workspace: `nurse` for Nursing, `doctor` for Doctor.
- `canEnterWorkspace` then also requires **that feature's registry entry requirement**: any hospital-scoped code of its permission domain (`nursing.*` or `doctor.*`), with the patient self-service codes removed as in F-01.
- It uses the registry that already existed in P16.01. No role name and no hardcoded code list is added, and no workspace is unlocked that was hidden before.
- Route gating uses the same function: a nurse's deep link to `/doctor/*`, or a doctor's to `/nursing/*`, shows `AccessDenied` with **no** data hook mounted.

| Identity | Before F-02 | After F-02 |
|---|---|---|
| Nurse (`nursing.*` codes, no `doctor.*`) | Nursing **and Doctor** | Nursing only |
| Doctor (`doctor.*` codes, no `nursing.*`) | Doctor **and Nursing** | Doctor only |
| Codes shared by both only (`encounter.read.assigned`, `workflow.task.*`) | Nursing and Doctor | neither (fail closed); Care records and Workflow unchanged |

### Tests

| Test | File |
|---|---|
| 4 F-02 tests ("F-02 correction (P16.05, MOB-CARE-03/09/17)"): the shared own-context reads alone would satisfy both (the defect); a nurse is never offered Doctor and a doctor never Nursing; the entry requirement comes from the P16.01 registry domains, not role names; both domains → both workspaces, patient-only → neither | `src/navigation/workspace-catalog.test.ts` |
| "doctor is navigable and not deferred; `canEnterWorkspace`" | `src/features/nursing/nursing-units.test.tsx` |
| Doctor scenarios A, 13 tests (F-01 and F-02 denial on the doctor routes, with no doctor request) | `src/features/doctor/doctor-scenarios.test.tsx` |
| Web, Chromium: chooser offers Doctor and not Nursing to a doctor; a nurse is not offered Doctor; a nurse's deep link to the doctor inbox is denied with no doctor request; a patient-only deep link to a review is denied | `doctor-web-verification-results.json` |

Existing `workspace-catalog` expectations that assumed the shared code alone unlocked Nursing were updated to hold a `nursing.*` code, and the test "assigns every permission-protected operation to exactly one workspace and invents none" was renamed to "… to exactly one workspace or deferred contract area …", because P11 publishes operations (appointments, cleaning, ambulance and others) whose screens belong to later packages. They are listed in `DEFERRED_CONTRACT_AREAS` as **deferred and never navigable**.

## Adapted web regression checks (cumulative for P16.05)

| Script | Adapted check | Reason |
|---|---|---|
| P16.04 patient | "patient-only member lands on the dashboard at /" → "… at /patient" | F-01 |
| P16.03 navigation | the `/workspace/nursing` deep link resumes to `/nursing` (not the shell) **and, because the P16.03 identity holds no `nursing.*` code, is denied there** | P16.05 Nurse workspace; F-02 |
| P16.03 navigation | "home shows only permitted workspaces": no Nursing tile for that identity; Care records and Workflow still shown | F-02 |
| P16.03 navigation | after switching to a patient-only hospital, the patient dashboard is shown instead of the chooser, still with no nursing workspace | F-01 |
| P16.03 navigation | "navigation reset to home" expects `/patient` there | F-01 |

The adapted copies are kept with the run evidence in the session scratchpad. The other checks are unchanged. Totals: P16.04 22 / 22, P16.03 24 / 24.
