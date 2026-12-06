# Patient → Nurse → Doctor → Patient coordination (MOB-CARE-14/15)

## Source rules (P07, `docs/architecture/clinical-coordination.md` @ 9744482, SHA-256 `7af8f864…`)

1. A nurse requests a doctor review only while working the nursing task (task IN_PROGRESS). There is one review per nursing task. The request names a physician of the encounter's current care team, a destination department and a reason (ASSISTANCE / SUPERVISOR / BLOCKED / REASSIGNMENT).
2. Every nursing command carries the **originating nursing task version**.
3. A clarification (outcome ADDITIONAL_INFORMATION_REQUIRED) is answered by the nurse. The doctor then issues a **new version**; a clarification is never acknowledged.
4. Only a **final effective** version is acknowledged, by its **exact `responseId`**. Reading is not acknowledging. An amendment needs its own acknowledgement.
5. Acknowledging NURSING_FOLLOW_UP_REQUIRED creates a follow-up nursing task.
6. Resolution requires all three:
   - the doctor's review task COMPLETED;
   - the effective response acknowledged;
   - the follow-up COMPLETED or VERIFIED, if one exists.
7. While a review is unresolved, the server refuses completion of the nursing task.

The app implements the nurse side of each rule **as presentation and command construction**. The server enforces them. The mock backend models the server checks so that the tests can prove the app never claims a state the server has not reported.

## The 12 stages (scenario I, synthetic)

The test uses one signed-in member holding both patient and nurse codes, and one fake network: patient paths go to the patient mock and every other path to the nursing mock.

| # | Stage | Performed by |
|---|---|---|
| 1 | Patient creates an assistance request | **app** (patient workspace) |
| 2 | Request is assigned as a nursing task offered to the nurse | backend **fixture**. This is a manager or assignment step; mobile does not perform it |
| 3 | Nurse sees the assignment and the patient's words | **app** |
| 4 | Nurse accepts | **app** |
| 5 | Nurse starts | **app** |
| 6 | Nurse requests a doctor review (physician, reason, destination; confirmation) | **app** |
| 7 | Doctor accepts the review | **SIMULATED** (mock `doctor.accept`; no P08 contract) |
| 8 | Doctor asks for clarification | **SIMULATED** (`doctor.respond(ADDITIONAL_INFORMATION_REQUIRED)`) |
| 9 | Nurse answers the clarification | **app**; the stage becomes awaitingAmendment |
| 10 | Doctor amends with a final outcome | **SIMULATED** (`doctor.respond(REVIEW_COMPLETED)`) |
| 11 | Nurse acknowledges the exact new version. Doctor completes (**SIMULATED**). Nurse resolves | **app**, apart from the doctor's completion |
| 12 | Nurse completes the task; the patient sees the server-reported status | **app** |

Scenario F adds:

- an amendment between reading and acknowledging is refused (version conflict), and the newer version needs its own acknowledgement;
- a mandatory follow-up blocks resolution, and "resolved" appears only after the server says so;
- an unknown review state is shown as unknown.

Scenario D adds that completion is refused while a review is unresolved.

The web run repeats stages 3–6 and 11–12 in Chromium, with the doctor steps again performed by the script's mock. It checks:

- reading does not acknowledge;
- the acknowledgement targets the exact effective `responseId` with the nursing task version;
- "resolved" is not shown before the server resolves;
- "completed" is shown only after the authoritative response.

## Status

**MOB-CARE-14 PASS (synthetic)** for the nurse side.

**MOB-CARE-15 PARTIAL.** The chain is exercised end to end only with SIMULATED doctor steps. The doctor half needs the Doctor Management contract (P08/P11), which is not published, and a Doctor workspace (MOB-CARE-09..13, BLOCKED). No result here is real backend integration.
