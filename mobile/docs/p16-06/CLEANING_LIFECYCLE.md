# Cleaning and hygiene lifecycle as presented by the mobile client

The authoritative model is the P02.10.01 database contract, exposed through 36 INT-01 operations. The client renders server state and offers commands; it never changes state locally. The legacy MVP table `public.kerkesat_pastrimit` is **not** read or written. The legacy screen remains unreachable, as asserted by the P16.03 invariant tests.

## Request (patient, nurse, operational)

| Origin | Operation | Context rule |
|---|---|---|
| Patient self-service | `createOwnCleaningRequest` | The current encounter location resolved by the server. There is no free room choice. |
| Nurse-assisted | `createNurseAssistedCleaningRequest` | Started from an **active encounter row** in the nurse workspace. The encounter id is passed and the location is not substituted. |
| Operational | `createOperationalCleaningRequest` | Authorized staff choose from `listCleaningLocations`. |

Request status: `OPEN` → `COMPLETED` or `CANCELLED`. Progress and history (`listCleaningRequestHistory`) are shown per perspective:

- `patient`: only the patient's own requests, through the verified link;
- `originator`: staff who raised the request.

No diagnosis or clinical record is shown to the worker or the supervisor.

## Task, assignment, attempt, inspection

```
Task:        PENDING → ASSIGNED → ACCEPTED → IN_PROGRESS → PENDING_VERIFICATION → VERIFIED → COMPLETED
                                                     ↑                │ reject (corrective attempt)
                                                     └────────────────┘
             any open state → CANCELLED (authorized finish)
Assignment:  OFFERED → ACCEPTED | REJECTED | REVOKED → FINISHED
Inspection:  PENDING → APPROVED | REJECTED | VOIDED
```

The commands offered are computed in `cleaning-presentation.ts › offeredTaskCommands`. Each is also gated by its own operation's `x-authorization`.

| Perspective | Command | Offered only when |
|---|---|---|
| worker | accept / decline | the task is `ASSIGNED`, the assignment is `OFFERED`, and it is **the caller's own** |
| worker | start | the task is `ACCEPTED` and the assignment is the caller's own |
| worker | record checklist item | the task is `IN_PROGRESS` and has an attempt; evidence is recorded per item and is **immutable** |
| worker | submit for inspection | every **mandatory** item has a recorded outcome |
| supervisor | assign or reassign | the task is `PENDING`, `ASSIGNED` or `ACCEPTED`; the worker comes from `listEligibleCleaningWorkers` |
| supervisor | priority | the caller holds **all three** priority codes (SD-P16.06-01) |
| supervisor | approve | the task is `PENDING_VERIFICATION`, every mandatory item is `PASS`, and the inspected work is **not** the caller's own |
| supervisor | reject (`CHECKLIST_FAILED`, `WORK_INCOMPLETE`, `AREA_UNAVAILABLE`) | same, but not the caller's own; this opens a **new corrective attempt** and the failed attempt's evidence is kept (scenario H) |
| supervisor | close | the task is `VERIFIED` |
| supervisor | cancel | any open state except `VERIFIED` |

Closed or cancelled work offers nothing.

## Distinctions that are preserved

- **Submission is not verification, and verification is not completion.** They are three separate states, and each is reached only through the server.
- **Cleaning completion is not bed availability**, and room hygiene is not an Emergency reservation. No bed, occupancy or emergency operation is called or implied.
- **Vehicle cleaning is not ambulance readiness.** No ambulance operation is called; Ambulance is deferred to P16.07.
- **No self-approval.** This is checked in the UI (`U`, scenario H) and is enforced by the synthetic backend in the same way as by the published contract.

## Checklists (administration)

- Templates and revisions are managed only with `cleaning.checklist.manage`. The server verifies it against `HOSPITAL_ADMIN`. **Supervisor context never implies it**, so the two are evaluated separately.
- A revision draft is validated with the published rules before it is sent:
  - 1–64 steps;
  - unique codes matching `^[A-Z0-9][A-Z0-9_-]*$`, of at most 32 characters;
  - labels of 1–160 characters;
  - at least one mandatory step.
- Publishing a revision does **not** change tasks already bound to an earlier revision (scenario I).

## Schedules and occurrences (supervisor)

- Schedules are created and revised for an authorized supervisor department, with revision history.
- Occurrences are generated **manually, one hospital-local date at a time**. The server refuses a DST gap, a weekday outside the schedule and a duplicate occurrence (scenario J).
- The client adds **no** automatic scheduling infrastructure: no timers, no background generation.
