# Equipment and Maintenance — lifecycle (P16.08-B)

This document records how the mobile client presents the Equipment and Maintenance lifecycle of the pinned P15 contract (39 operations, prefix `/api/v1/hospitals/equipment`).

**Sources.** Citations refer to the P15 narrative in the verified extraction; since the cloud handoff (2026-12-08) a checksum-verified copy is in `contracts/narrative/P15-9e1367c/` (`npm run contracts:narrative`) (`CONTRACT_SOURCE.md` § Narrative documents):

- **[EQ]** `docs/architecture/equipment-and-maintenance.md`;
- **[API]** `docs/architecture/equipment-maintenance-management-api.md`.

The schema authority is the pinned OpenAPI, summarised in `CONTRACT_DIGEST.md` § B.

**The client never decides the lifecycle.** It:

- shows `lifecycle`, `technicalCondition`, `operationalEnabled`, `eligible`, `reserved`, `available`, the reservation `phase`, `heldByCaller`, `taskStatus`, `requestStatus`, `assignmentStatus`, `assignedToCaller`, the submission `status` and the inspection `passed` flag exactly as returned;
- offers an action only when the operation's `x-authorization` codes allow it (`canOp`) and the returned state makes it plausible;
- leaves every precondition it cannot see (steward department, holder, accepted technician, inspector and submitter identity, safety generation, current checklist revision, open defects, time reached) to the server.

**No decimals.** No Equipment and Maintenance field is a decimal. `decimal.ts` was not created; it is left to Laboratory (P16.08-C), the first area that publishes decimal values.

## 1. States

| Fact | Values (published) | Shown as |
|---|---|---|
| Lifecycle | `ACTIVE`, `INACTIVE`, `RETIRED` | text |
| Technical condition | `UNKNOWN`, `DEFECT_REPORTED`, `OUT_OF_SERVICE`, `UNDER_MAINTENANCE`, `PENDING_VERIFICATION`, `VERIFIED`, `SERVICEABLE` | text + tone (`eq.condition.*`); `VERIFIED` reads "Repair verified (not yet in service)" |
| Usability | derived for display only from returned facts: `available` / `reserved` / `notUsable` | text + tone (`eq.usability.*`) |
| Reservation phase | `PLANNED`, `CONFIRMED`, `IMMEDIATE_HELD`, `ACTIVE`, `OVERRUN`, `MISSED_PENDING`, `RELEASED`, `CANCELLED`, `COMPLETED`, `MISSED` | text; `IMMEDIATE_HELD` "Held (not in use)" and `ACTIVE` "In use" are distinct |
| Task status | `PENDING`, `ASSIGNED`, `ACCEPTED`, `IN_PROGRESS`, `PENDING_VERIFICATION`, `VERIFIED`, `COMPLETED`, `CANCELLED` | text + tone |
| Request status | `OPEN`, `COMPLETED`, `CANCELLED` | text |
| Assignment | `OFFERED`, `ACCEPTED`, `REJECTED`, `REVOKED`, `FINISHED` | text |
| Submission | `PENDING`, `APPROVED`, `REJECTED`, `VOIDED` | text + tone |

**Usable (display) = every returned fact agrees:** `eligible` AND `lifecycle = ACTIVE` AND `operationalEnabled` AND `technicalCondition = SERVICEABLE` AND `categoryActive` (`isUsable`, fail closed). A row claiming `eligible` on a restricted asset is still shown "Not usable".

## 2. Transitions and who may request them

| Command | Operation | Codes | Context the server decides ([EQ] / [API]) |
|---|---|---|---|
| Register | `registerEquipmentAsset` | `equipment.asset.register` | hospital scope, or the caller's own department as steward; unique code and identity; active category. Result `ACTIVE / UNKNOWN` |
| Configure category | `configureEquipmentCategory` | `equipment.catalog.manage` | hospital administrator |
| Publish checklist | `publishEquipmentChecklist` | `equipment.catalog.manage` | active category; immutable revision; earlier releases stop qualifying |
| Assign steward | `assignEquipmentSteward` | `equipment.asset.manage` | hospital administrator only; no reservation and no open work |
| Relocate / close location | `relocateEquipmentAsset` | `equipment.location.manage` | steward scope; consistent topology; destination department; no reservation, no open work |
| Activate / deactivate | `setEquipmentActivation` | `equipment.asset.manage` | explicit change; not `RETIRED`; no reservation, no open work |
| Retire | `retireEquipmentAsset` | `equipment.asset.retire` | terminal; no reservation, no open work |
| Reserve | `reserveEquipmentAsset` | ANY `equipment.reservation.manage`, `equipment.inspection.record` | OPERATIONS: administrator, asset `available`. INSPECTION: steward-department technician |
| Release | `releaseEquipmentReservation` | same ANY | only the original holder, only OPERATIONS / INSPECTION rows |
| Report defect | `reportEquipmentDefect` | `equipment.defect.report` | steward department; for an unstewarded transport reference, the hospital administrator or transport staff |
| Restrict | `restrictEquipmentAsset` | `equipment.restriction.manage` | steward scope; the hold is kept; `attentionRequired` when another domain has it IN USE |
| Record inspection | `recordEquipmentInspection` | `equipment.inspection.record` | holder of the INSPECTION hold, or the accepted technician under the MAINTENANCE hold; current revision |
| Return to service | `restoreEquipmentService` | `equipment.service.restore` | another person than the inspector; latest positive inspection on the current revision and safety generation; no open defect, work or reservation; for maintenance evidence an APPROVED submission and a COMPLETED request |
| Create maintenance | `createEquipmentMaintenanceRequest` | `maintenance.request.create` | steward department; one open work per asset; CORRECTIVE names an open defect |
| Assign technician | `assignEquipmentMaintenanceWorker` | `maintenance.task.assign` | before the start; a technician of the department; `replaceActive` states an explicit replacement |
| Accept / decline | `respondToEquipmentMaintenanceAssignment` | `maintenance.task.accept` | the offered technician |
| Priority | `setEquipmentMaintenancePriority` | `maintenance.priority.manage` | department scope; open request |
| Start | `startEquipmentMaintenance` | `maintenance.task.execute` | accepted technician; restrictive condition; no competing reservation; a CONFIRMED plan only inside its window |
| Record work | `recordEquipmentMaintenanceWork` | `maintenance.work.record` | accepted technician; `IN_PROGRESS` |
| Submit | `submitEquipmentMaintenance` | `maintenance.task.submit` | work of this attempt and the inspection of the hold |
| Verify | `verifyEquipmentMaintenance` | `maintenance.task.verify` | another technician of the department, neither submitter nor inspector. APPROVE needs current positive evidence; REJECT keeps the reason, raises the attempt and the safety generation |
| Complete / cancel | `finishEquipmentMaintenance` | `maintenance.request.close` | completion needs `VERIFIED` and releases the hold (condition kept); ordinary cancellation only before the start |
| Plan / decide plan | `planEquipmentMaintenance`, `decideEquipmentMaintenancePlan` | `equipment.maintenance.schedule` | before the start; interval `[startsAt, endsAt)`; CONFIRM a planned slot, CANCEL an unstarted one, MISSED only after its end |
| Schedule | `configureEquipmentPreventiveSchedule` | `maintenance.schedule.manage` | new immutable revision carrying the hospital time zone |
| Generate occurrence | `generateEquipmentPreventiveOccurrence` | `maintenance.schedule.manage` | active revision; due date on the interval in `[startDate, endDate)`, reached in the hospital zone; the same date returns the same request |

## 3. Domain boundaries (`IMPLEMENTATION_GUIDE.md` § 6)

| Boundary | How the client keeps it | Evidence |
|---|---|---|
| Registered ≠ serviceable | A registered asset is shown `ACTIVE`, "Condition unknown", "Not usable"; OPERATIONS reservation is not offered; the rule `eq.rule.registeredNotServiceable` is shown on the form | S A; R registration; U presentation |
| Inspection ≠ release | A passed inspection leaves the condition unchanged; restoration is a separate command on the history screen | S A, F; R inspection, restoration |
| Work completion ≠ verified repair ≠ authorized restoration | Three commands with three texts (`complete`, `approve`, `restoreService`); `VERIFIED` reads "not yet in service"; after completion the request states `eq.rule.completedStillNeedsRestoration` | S D; UI "completed maintenance …"; R verification, completion |
| Reservation ≠ availability ≠ use | `reserved`, `available` and the phase are separate texts; HELD vs IN USE; planned rows are reservations, not use | S B, J; U "reservation ≠ availability ≠ use"; R reservations |
| Restricted equipment never usable, no override | `isUsable` fails closed; no command restores usability except inspection + restoration by another authorized person; `eq.rule.noOverride` shown | S C; U "there is no override"; UI restriction |
| No duplicate asset registry | Equipment reads and writes the SAME canonical rows and reservation table as Internal Transport; Transport's `operationallyAvailable` is the canonical eligibility | S C (Transport sees the restriction and the defect) |

## 4. Versions

Every command carries a version exactly as last read; nothing is incremented on the client.

- Asset commands: the ASSET `version`.
- Maintenance commands: the REQUEST `version`.
- `createEquipmentMaintenanceRequest`: the ASSET `version` (MOCK assumption 7).
- Category commands: the CATEGORY `version`; `0` when the category does not exist yet.
- Schedule commands: the SCHEDULE `version`; `0` when the asset has no schedule (the read answers 404).

Consequential acts (`CONSEQUENTIAL_EQUIPMENT_ACTIONS`: publish checklist, assign steward, relocate, activation, retire, release, restrict, return to service, configure schedule, assign, start, submit, verify, finish, decide plan) ask for confirmation and re-read the versioned row immediately before sending. A changed version is refused locally (nothing is sent) and the runner shows the conflict with a refresh.

## 5. Access (perspectives)

Thirteen perspectives, each from the code of one operation (`equipment-access.ts`): registry reader, catalog manager, registrar, asset manager, defect reporter, safety manager, inspector, service authority, maintenance planner, technician, verifier, scheduler, history reader. They decide visibility only.

- The two reservation operations publish `ANY [equipment.reservation.manage, equipment.inspection.record]`. The narrative purpose split selects what is offered: OPERATIONS with `equipment.reservation.manage`, INSPECTION with `equipment.inspection.record`.
- A defect reporter without `equipment.asset.read` can enter the workspace home, which states that reporting needs an asset reader (open question 1).
- Every screen first checks its own read; a denied or malformed deep link makes zero Equipment requests (UI § denied).

## 6. MOCK assumptions (synthetic backend `src/test-utils/services-backend/equipment.ts`)

The rules below are enforced by the synthetic backend beyond the schema and the narrative. They are **not** claims about the real backend.

1. Transport's `operationallyAvailable` is a read of the canonical `eligible` (a getter on the same asset row).
2. The adopted transport assets that Transport declared operationally available are commissioned by the fixture: `SERVICEABLE` with a release on revision 1, generation 1. The unavailable one is `OUT_OF_SERVICE` without a release. [EQ] says the import itself starts `UNKNOWN`. Adopted assets have no steward; code = display name = transport reference.
3. `equipment.maintenance.schedule` (not in the narrative role matrix) is held by both administrator perspectives.
4. An asset's `checklistRevisionId` is the current revision of its category.
5. INSPECTION reservation: an `ACTIVE` asset without an unfinished reservation and not under work, in any other technical condition (that is how `UNKNOWN` or restricted assets are commissioned). OPERATIONS needs `available`.
6. Inspection: a result key outside the revision answers 400; omitted items are recorded `NOT_TESTED`; `passed` = no `FAILED` item and no mandatory `NOT_TESTED` item.
7. `createEquipmentMaintenanceRequest`: `version` is the asset version (not raised); `departmentId` must be the steward department; a new request starts at priority `NORMAL`, version 0.
8. Category and schedule: `version` 0 names an absent row; a new row starts at version 0. `generateEquipmentPreventiveOccurrence` carries the schedule version.
9. Plans: one unresolved plan per request; the plan must end in the future; a non-`Z` offset must equal the hospital-zone offset at that instant (else 400); an immediate hold conflicts with every plan; plans do not overlap.
10. The attention event is named `equipment.<purpose>.attention_required` and is recorded when a restriction hits equipment IN USE by a domain other than maintenance.
11. Activation also sets `operationalEnabled`; retirement clears it and closes the location.
12. Relocation topology fixture: building → floor → room (a room needs its floor and department); ward within a department. A department administrator relocates only into its own department (403). Closing an absent location answers 409.
13. Read context: hospital scope (the hospital administrator fixture) or the steward department. Out of context answers 404; unstewarded assets are visible only with hospital scope.
14. Error ordering for commands: 404, then the version 409, then the context 403, then the state 409.
15. An unchanged command (same steward, same priority, same category values, same activation) answers 409.
16. Restoration is refused while the current release still qualifies (same revision and generation); a new checklist revision or a safety event re-opens it.
17. REJECT clears the request's inspection, keeps the hold and returns the task to `IN_PROGRESS`.
18. Completion releases the MAINTENANCE hold as `COMPLETED` and keeps the condition (`VERIFIED`); cancellation revokes the assignment and cancels unstarted plans.
19. Defect reporting for an unstewarded transport reference is allowed to any holder of a `transport.*` code (plus the defect code) or to the hospital scope.
20. Generation: the same schedule and due date returns the same request even if conditions changed since; generation is refused while the asset has open work.
21. Fixture: the emergency category is inactive; one analyzer has an open defect; one asset is registered `UNKNOWN`; one asset belongs to department B.
22. `VOIDED` is never produced.
23. Identifiers use the synthetic prefix `5e720000-0000-4000-8000-`. Install-time seeding uses fixed identifiers and instants only, so the Internal Transport scenarios see the identifiers and instants they saw before. The transport pickup now also stamps `startedAt` on the canonical TRANSPORT reservation (it is IN USE); all 123 transport tests pass unchanged.

## 7. Open questions / contract gaps

1. **Reporter without asset read.** `reportEquipmentDefect` needs the asset `version`, which only `getEquipmentAsset` / `listEquipmentAssets` (`equipment.asset.read`) return. A reporter-only member cannot obtain it; the home says so.
2. **Reservation rows publish no request or holder identity.** The plans screen lists all reservations of the asset and relies on one open work per asset; the inspection screen relies on `heldByCaller`.
3. **When is a submission `VOIDED`?** The value is published; the narrative does not say which act produces it. The MOCK never produces it.
4. **Plan vs immediate hold.** [EQ] says an open request may be planned during a reservation, and also that an immediate hold conflicts with every unresolved plan. The MOCK refuses planning while an immediate hold exists.
5. **Which role holds `equipment.maintenance.schedule`** (P02.10.05) is not in the role matrix.
6. **No open-defect list.** A CORRECTIVE request takes its defect from the asset history (`kind=defect`), which needs `maintenance.history.read`.
7. **Meaning of `checklistRevisionId`** on the asset (current category revision vs the revision of the last release) is not stated.
8. **`operationalEnabled` vs lifecycle.** No command sets `operationalEnabled` alone.
9. **No staff, department or location directory** in this area. Steward, department and location parts are entered as identifiers; the worker list gives staff codes only.
10. **`createEquipmentMaintenanceRequest.version`** is published without naming which row it refers to (asset assumed).
11. **No schedule list.** A preventive schedule is reached per asset only.
12. **Reservation `ANY` requirement vs the narrative purpose split** (administrator for OPERATIONS, technician for INSPECTION): the client narrows what it offers; the server decides.
