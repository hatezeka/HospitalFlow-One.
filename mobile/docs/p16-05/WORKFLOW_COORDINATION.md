# Patient → Nurse → Doctor → Patient coordination (MOB-CARE-14/15)

## Source rules

P07 `docs/architecture/clinical-coordination.md` @ 9744482 (SHA-256 `7af8f864…`) for the nurse side; P08 `docs/architecture/doctor-management-api.md` @ bae1b57 (SHA-256 `d1854678…`) for the doctor side.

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

Doctor side (P08): the doctor accepts an OFFERED assignment, starts, then either submits one final outcome or requests a structured clarification; amends the effective version by its `responseId`; and completes only after the effective final version is acknowledged. A follow-up task is FINISH_TO_START on the doctor task. There is no doctor reject operation, and the manager closes the request.

The app implements both sides of each rule **as presentation and command construction**. The server enforces them. The mock backend models the server checks so that the tests can prove the app never claims a state the server has not reported.

## The 13 conceptual steps through the app (doctor scenario E, synthetic)

Test: `doctor-scenarios.test.tsx` › E › "runs the 13 conceptual steps on the P07/P08 lifecycles; every patient, nurse and doctor step is app-driven".

The test uses one fake network and **one synthetic member who holds the patient, nurse and doctor codes in one hospital**, so every role can be driven through one app instance. (The separation of the roles is tested separately: F-01/F-02, doctor scenario A and the web checks.) Every **app** step is a button pressed in the rendered app, through the real router, session, `useHospitalApi` and `createApiClient`. Only steps that belong to a role outside mobile are **fixtures**.

| # | Step | Performed by |
|---|---|---|
| 1 | Patient creates an assistance request | **app** (patient) |
| 2 | Request assigned as a nursing task offered to the nurse | **fixture** (manager; outside mobile) |
| 3 | Nurse accepts and starts the nursing task | **app** (nurse) |
| 4 | Nurse requests a doctor review (physician, reason, destination; confirmation) | **app** (nurse) |
| 5 | Doctor accepts and starts the review | **app** (doctor) |
| 6 | Doctor requests a structured clarification (`effectiveResponseId: null`) | **app** (doctor) |
| 7 | Nurse answers the clarification | **app** (nurse) |
| 8 | Doctor amends the effective version with a final outcome | **app** (doctor) |
| 9 | An obsolete acknowledgement is refused by the server (409); nothing is shown as acknowledged | **app** (nurse). The newer version is created by a **fixture** amendment ("second device"), to make the acknowledgement obsolete |
| 10 | Nurse acknowledges the exact effective version; the mandatory follow-up is created | **app** (nurse) |
| 11 | Starting the follow-up is refused until the doctor completes (FINISH_TO_START); the doctor completes after acknowledgement | **app** (nurse, then doctor) |
| 12 | Nurse finishes the follow-up, resolves the review and completes the nursing task | **app** (nurse) |
| 13 | Manager closes the request; the patient sees the server-reported progress | close: **fixture** (manager); reading: **app** (patient) |

No doctor step is SIMULATED any longer. The fixtures are labelled in the test and change the synthetic backend through its HTTP router, so they pass the same version, idempotency and lifecycle checks as the app's calls.

The web run (`doctor-web-verification-results.json`, 3 coordination checks) repeats the chain in Chromium: nurse accepts and starts; nurse requests the review; doctor accepts, starts and responds; obsolete acknowledgement refused; nurse acknowledges the exact effective version; doctor completes after acknowledgement; nurse resolves and completes. All of these are app-driven. It also checks that the doctor's review screen never shows the private description. Screenshot `screenshots/doctor/23-coordination-nurse-completed-en.png`.

## Other coverage

- **Nurse scenario I** (`nursing-scenarios.test.tsx`, 12 stages, from the partial checkpoint) still exists unchanged. In it, the doctor's steps are performed by labelled **SIMULATED** mock helpers. It is kept as a nurse-side regression; MOB-CARE-15 relies on doctor scenario E.
- **Doctor scenario C:** clarification → nurse answer → amendment of the exact effective version → acknowledgement → completion; an amendment made elsewhere is refused; premature completion is never offered and is refused by the server; a follow-up blocks further amendment; without a follow-up, a new version needs a new acknowledgement.
- **Nurse scenario F:** an amendment between reading and acknowledging is refused, and the newer version needs its own acknowledgement; a mandatory follow-up blocks resolution; "resolved" appears only after the server says so.
- **Nurse scenario D:** nursing completion is refused while a review is unresolved.

## Status

**MOB-CARE-14 PASS (synthetic):** acknowledgement of the exact effective version, obsolete acknowledgement refused, mandatory follow-up, follow-up ordering, on both sides.

**MOB-CARE-15 PASS (synthetic):** the full chain runs through the app for every patient, nurse and doctor step. The manager steps (2 and 13) are fixtures because they are outside the mobile scope. No result here is real backend integration.

**Limitation:** the in-app chain uses a single member holding all three code sets. A real deployment has three different people; the server, not the app, checks that the doctor is the assigned physician and that the nurse is the responsible nurse.
