# Screen ↔ operation mapping (P16.08)

One row per published operation. Perspectives come from the operation's `x-authorization` codes and from server-returned context: the offered or accepted worker, the nominated receiver, and the source or destination department. Role names are never used. Every screen fails closed when its first read is not authorized: it shows "access denied" and makes zero protected requests.

Test evidence for § A (§ B, § C and § D name their own files):
- **S** `src/features/internal-transport/transport-scenarios.test.ts` (REAL typed client + MOCK services backend). § Z asserts that each of the 29 operations answered 2xx at least once. § L asserts a 403 for every missing code of every operation.
- **U** `transport-units.test.ts`.
- **UI** `transport-ui.test.tsx`, rendered through expo-router with the real root navigator.
- **R** `transport-render.test.tsx`: rendered flows of every form and command screen (same harness as UI).

Route prefix (§ A) `/transport`. Detail routes live under `/transport/requests/[requestId]`.

## A Internal Transport (29)

| operationId | Screen / route | Codes | Mutation UI | Evidence |
|---|---|---|---|---|
| `listInternalTransportModes` | Modes `/transport/modes`; mode choice on Create and on the Return section | ANY `transport.mode.manage`, `transport.request.read` | — | S A; U screens; R |
| `listInternalTransportEquipment` | Equipment `/transport/equipment`; request Equipment `…/equipment` | ALL `transport.equipment.read` | — | S D; R |
| `listInternalTransportRequests` | Requests `/transport/requests` (`view=ALL`); My tasks `/transport/inbox` (`view=ASSIGNED`) | ALL `transport.request.read` | — | S M (230 rows, 3 pages), assignment; UI list, empty |
| `getInternalTransportRequest` | Request `/transport/requests/[requestId]` (header of every request screen; re-read before consequential acts) | ALL `transport.request.read` | — | S all; UI loading, error + retry; R |
| `createInternalTransportRequest` | Create `/transport/create` | ALL `transport.request.create` | form + CommandRunner | S A; UI denied for the worker; R |
| `rescheduleInternalTransport` | Destination `…/destination` (reschedule form) | ALL `transport.request.reschedule` | form + confirmation | S C; R |
| `createInternalTransportReturn` | Request (Return section, shown when `awaitingReturn`) | ALL `transport.return.create` | form + CommandRunner | S B; R |
| `listInternalTransportWorkers` | Assignment `…/assignment` (worker picker) | ALL `transport.task.assign` | — | S assignment; UI denied for the worker; R |
| `listInternalTransportAssignments` | Assignment (history) | ALL `transport.history.read` | — | S assignment, H; R |
| `assignInternalTransportWorker` | Assignment (`replace` follows the effective assignment as returned) | ALL `transport.task.assign` | confirmation dialog | S assignment; R |
| `respondToInternalTransportAssignment` | Request (accept / decline of the current offer) | ALL `transport.task.accept` | CommandRunner; decline confirmed | S assignment; U commands; R |
| `reserveInternalTransportEquipment` | Request Equipment (select a canonical asset of the mode's kind) | ALL `transport.equipment.reserve` | CommandRunner | S D; R |
| `releaseInternalTransportEquipment` | Request Equipment | ALL `transport.equipment.reserve` | confirmation dialog | S D; R |
| `getInternalTransportDestination` | Destination (facts card) | ALL `transport.request.read` | — | S C, E; R |
| `evaluateInternalTransportDestination` | Destination | ALL `transport.readiness.evaluate` | CommandRunner | S E, K; R |
| `getInternalTransportDestinationReservation` | Destination (bed reservation card) | ALL `transport.request.read` | — | S C, B, H; R |
| `reserveInternalTransportDestination` | Destination (PERMANENT plan with a bed, REQUESTED) | ALL `transport.request.reschedule` | confirmation dialog | S C (exclusive, 409); R |
| `confirmInternalTransportPickup` | Request | ALL `transport.patient.pickup` | confirmation dialog | S E, C, N; R |
| `startInternalTransportMovement` | Request | ALL `transport.task.execute` | CommandRunner | S J; R |
| `confirmInternalTransportArrival` | Request (effective plan and destination room as last read) | ALL `transport.destination.arrive` | CommandRunner | S F; R |
| `submitInternalTransportHandover` | Request (receiver identifier input) | ALL `transport.handover.submit` | form + CommandRunner | S F; R |
| `confirmInternalTransportHandover` | Request (nominee; exact submission) | ALL `transport.handover.confirm` | confirmation dialog | S F; R |
| `applyInternalTransportCareLocationTransfer` | Request (PERMANENT, HANDED_OVER, not applied) | ALL `transport.care.transfer` | confirmation dialog | S B/G; U boundaries; R |
| `completeInternalTransportRequest` | Request (blockers shown as reported) | ALL `transport.task.complete` | confirmation dialog | S B, I; UI confirm flow, blockers |
| `cancelInternalTransportRequest` | Request (REQUESTED only; after pickup a notice) | ALL `transport.request.cancel` | confirmation dialog | S H; UI no cancel after pickup; R |
| `escalateInternalTransportRequest` | Request (reason chosen explicitly) | ANY `transport.escalation.manage`, `transport.escalation.report` | CommandRunner | S I; R |
| `resolveInternalTransportEscalation` | History `…/history` (select an escalation event) | ALL `transport.escalation.manage` | confirmation dialog | S I; R |
| `listInternalTransportEvents` | History (events) | ALL `transport.history.read` | — | S A, C, I; R |
| `listInternalTransportPlans` | History (plans) | ALL `transport.history.read` | — | S A, C; R |

Two published codes, `transport.equipment.manage` and `transport.readiness.manage`, are required by no Internal Transport operation, so no screen offers anything for them.

## B Equipment and Maintenance (39)

Route prefix `/equipment`. Asset routes live under `/equipment/assets/[assetId]`; maintenance routes under `/equipment/maintenance/[requestId]`. Test evidence for this section: **S** `src/features/equipment/equipment-scenarios.test.ts` (§ Z: each of the 39 operations answered 2xx; § L: 403 for every missing code), **U** `equipment-units.test.ts`, **UI** `equipment-ui.test.tsx`, **R** `equipment-render.test.tsx`. Perspectives come from operation codes and from returned context (`heldByCaller`, `assignedToCaller`, the steward department); role names are never used (`EQUIPMENT_LIFECYCLE.md` § 5).

| operationId | Screen / route | Codes | Mutation UI | Evidence |
|---|---|---|---|---|
| `listEquipmentCategories` | Catalog `/equipment/catalog`; Register (category choice) | ALL `equipment.asset.read` | — | S F, G; R registration, catalog |
| `configureEquipmentCategory` | Catalog (configure section; `version` 0 for an absent category) | ALL `equipment.catalog.manage` | form + CommandRunner | S G; R catalog |
| `getEquipmentChecklist` | Catalog (selected category); Inspection (checklist of the asset's category) | ALL `equipment.asset.read` | — | S F, G; R catalog, inspection |
| `publishEquipmentChecklist` | Catalog (new immutable revision) | ALL `equipment.catalog.manage` | form + confirmation dialog | S F (revision invalidates releases); R catalog |
| `listEquipmentAssets` | Registry `/equipment/assets` (category, department, only-available filters) | ALL `equipment.asset.read` | — | S M (232 rows, 3 pages), S R (idempotent replay); UI registry |
| `getEquipmentAsset` | Asset `/equipment/assets/[assetId]` (header of every asset screen; re-read before consequential acts) | ALL `equipment.asset.read` | — | S all; UI loading, error + retry, not found |
| `registerEquipmentAsset` | Register `/equipment/register` | ALL `equipment.asset.register` | form + CommandRunner | S A (registered ≠ serviceable), S R (replay, key conflict); R registration |
| `assignEquipmentSteward` | Asset (steward department input) | ALL `equipment.asset.manage` | confirmation dialog | S H |
| `relocateEquipmentAsset` | Asset (location parts; close location) | ALL `equipment.location.manage` | confirmation dialog | S H |
| `setEquipmentActivation` | Asset (activate / deactivate; not while reserved) | ALL `equipment.asset.manage` | confirmation dialog | S H |
| `retireEquipmentAsset` | Asset (terminal) | ALL `equipment.asset.retire` | confirmation dialog | S H; UI stale version refused locally |
| `listEquipmentReservations` | Reservations `…/reservations`; Inspection (holds); Plans (interval rows) | ALL `equipment.asset.read` | — | S B, C, D, J; R reservations, inspection, plans |
| `reserveEquipmentAsset` | Reservations (OPERATIONS for the administrator perspective, INSPECTION for the technician) | ANY `equipment.reservation.manage`, `equipment.inspection.record` | CommandRunner | S A, B; R reservations |
| `releaseEquipmentReservation` | Reservations (the caller's own OPERATIONS / INSPECTION hold) | ANY `equipment.reservation.manage`, `equipment.inspection.record` | confirmation dialog | S B, C (Transport row never released); R reservations |
| `reportEquipmentDefect` | Asset (explicit severity and description) | ALL `equipment.defect.report` | form + CommandRunner | S C (transport coordinator, reporter), S R (stale version); R defect |
| `restrictEquipmentAsset` | Asset (explicit reason; no override exists) | ALL `equipment.restriction.manage` | confirmation dialog | S C (attentionRequired while IN USE by Transport); UI restriction |
| `recordEquipmentInspection` | Inspection `…/inspection` (hold, current revision, explicit outcome per item) | ALL `equipment.inspection.record` | form + CommandRunner | S A, D, E, F; R inspection |
| `restoreEquipmentService` | History `…/history` (inspections; passed entry) | ALL `equipment.service.restore` | confirmation dialog | S A, D, F; R restoration |
| `listEquipmentAssetHistory` | History (events / defects / inspections); New maintenance (open defects) | ALL `maintenance.history.read` | — | S A, C, D; R restoration, new maintenance |
| `listEquipmentMaintenanceRequests` | Maintenance `/equipment/maintenance`; Asset (maintenance section) | ALL `maintenance.history.read` | — | S K; UI empty list |
| `getEquipmentMaintenanceRequest` | Request `/equipment/maintenance/[requestId]` (header of every request screen; re-read before consequential acts) | ALL `maintenance.history.read` | — | S D, E, J, K; UI completed work; R lifecycle |
| `createEquipmentMaintenanceRequest` | New maintenance `…/new-maintenance` (explicit kind; CORRECTIVE names an open defect) | ALL `maintenance.request.create` | form + CommandRunner | S D, H, K; R new maintenance |
| `listEquipmentMaintenanceWorkers` | Assignment `…/assignment` (technicians of the department) | ALL `maintenance.task.assign` | — | S K; R assignment |
| `assignEquipmentMaintenanceWorker` | Assignment (`replaceActive` follows the returned assignment) | ALL `maintenance.task.assign` | confirmation dialog | S K; R assignment |
| `respondToEquipmentMaintenanceAssignment` | Request (accept / decline of the caller's own offer) | ALL `maintenance.task.accept` | CommandRunner; decline confirmed | S K; R accept |
| `setEquipmentMaintenancePriority` | Request (explicit priority) | ALL `maintenance.priority.manage` | CommandRunner | S K; R priority |
| `startEquipmentMaintenance` | Request (accepted technician) | ALL `maintenance.task.execute` | confirmation dialog | S D, J; R start |
| `recordEquipmentMaintenanceWork` | Request (work description) | ALL `maintenance.work.record` | form + CommandRunner | S D, E; R work |
| `submitEquipmentMaintenance` | Request (inspection of the hold, work of the attempt) | ALL `maintenance.task.submit` | confirmation dialog | S D, E; R submit |
| `verifyEquipmentMaintenance` | Request (another technician; APPROVE, or REJECT with an explicit reason) | ALL `maintenance.task.verify` | confirmation dialog | S D, E; R verification |
| `finishEquipmentMaintenance` | Request (complete after verification; cancel before the start) | ALL `maintenance.request.close` | confirmation dialog | S D, J, K; R completion, cancellation |
| `planEquipmentMaintenance` | Plans `…/plans` (window in the hospital zone) | ALL `equipment.maintenance.schedule` | form + CommandRunner | S J; R plans |
| `decideEquipmentMaintenancePlan` | Plans (CONFIRM / CANCEL / MISSED by returned phase) | ALL `equipment.maintenance.schedule` | CommandRunner; CANCEL and MISSED confirmed | S J; R plans |
| `listEquipmentMaintenanceHistory` | Request history `…/history` (work / verification) | ALL `maintenance.history.read` | — | S D, E; R completion |
| `getEquipmentPreventiveSchedule` | Schedule `…/schedule` | ALL `maintenance.schedule.manage` | — | S I; R schedule |
| `configureEquipmentPreventiveSchedule` | Schedule (create / revise; `version` 0 when none exists) | ALL `maintenance.schedule.manage` | form + confirmation dialog | S I; R schedule |
| `listEquipmentPreventiveScheduleRevisions` | Schedule (revisions) | ALL `maintenance.schedule.manage` | — | S I |
| `listEquipmentPreventiveOccurrences` | Schedule (occurrences) | ALL `maintenance.schedule.manage` | — | S I; R schedule |
| `generateEquipmentPreventiveOccurrence` | Schedule (explicit due date) | ALL `maintenance.schedule.manage` | form + CommandRunner | S I (idempotent by date); R schedule |

## C Laboratory (37)

Route prefix `/laboratory`. Order routes live under `/laboratory/orders/[orderId]`; item routes under `…/items/[itemId]`; the specimen route is `…/specimens/[specimenId]`. Test evidence for this section: **S** `src/features/laboratory/laboratory-scenarios.test.ts` (§ Z: each of the 37 operations answered 2xx; § L: 403 for every missing code), **U** `laboratory-units.test.ts`, **UI** `laboratory-ui.test.tsx`, **R** `laboratory-render.test.tsx`; decimals in `src/features/hospital-services/decimal.test.ts`. Perspectives come from operation codes and from returned context (the Care team, the laboratory department, the offered technician); role names are never used (`LABORATORY_LIFECYCLE.md` § 5). Every command carries the ORDER `version` as last read.

| operationId | Screen / route | Codes | Mutation UI | Evidence |
|---|---|---|---|---|
| `readLaboratoryOrders` | Orders `/laboratory` (department and encounter filters, sent only when valid) | ALL `laboratory.order.read` | — | S M (231 orders, 3 pages; cursor bound to filters and actor); UI list, filter, chooser |
| `readLaboratoryOrder` | Order `/laboratory/orders/[orderId]` (header of every order screen; re-read before consequential acts) | ALL `laboratory.order.read` | — | S all; UI loading, error + retry, not found |
| `readLaboratoryItems` | Order (items); Item, Processing, Results (the item of the path) | ALL `laboratory.order.read` | — | S all; UI order; R item flows |
| `readLaboratorySpecimens` | Order (specimens); Specimen (located in the order's pages, at most 10) | ALL `laboratory.order.read` | — | S E; U "a specimen outside the scanned pages is not found"; R custody |
| `readLaboratoryProcessing` | Processing `…/items/[itemId]/processing` (runs) | ALL `laboratory.order.read` | — | S G; R processing |
| `readLaboratoryVersions` | Results `…/items/[itemId]/results` (all versions; truncated after 10 pages) | ALL `laboratory.result.record` | — | S D, F; U truncation; R results |
| `readLaboratoryReleases` | Releases `…/releases` (`includeHistory` only when chosen) | ALL `laboratory.result.read.released` | — | S B, C; UI releases, superseded |
| `readLaboratoryHistory` | History `…/history` | ALL `laboratory.history.read` | — | S A; UI history |
| `readLaboratoryCustody` | Specimen (chain of custody) | ALL `laboratory.history.read` | — | S E (stage order, `occurredAt`); R custody |
| `readLaboratoryCatalog` | Catalog `/laboratory/catalog`; Create (tests); Order (add item); Register (specimen type) | ALL `laboratory.catalog.read` | — | S A; R creation, add item, registration |
| `readLaboratoryComponents` | Results (value inputs of the item's test revision) | ALL `laboratory.catalog.read` | — | S A; R record, correction |
| `createOrderLaboratory` | Create `/laboratory/create` (four identifiers, explicit tests) | ALL `laboratory.order.create` | form + CommandRunner | S A, I; R creation |
| `addItemLaboratory` | Order (before the review; explicit test) | ALL `laboratory.order.create` | form + CommandRunner | S A; R add item |
| `reviewOrderLaboratory` | Order | ALL `laboratory.order.review` | CommandRunner | S A; R review |
| `completeOrderLaboratory` | Order | ALL `laboratory.order.complete` | confirmation dialog | S A, B; R completion |
| `addDependencyLaboratory` | Item (explicit predecessor and rule) | ALL `laboratory.order.review` | form + CommandRunner | S E; R dependency |
| `cancelItemLaboratory` | Item (explicit reason) | ALL `laboratory.order.cancel` | form + confirmation dialog | S E (guards); R cancellation |
| `registerSpecimenLaboratory` | Register `…/register-specimen` (explicit type, items, accession) | ALL `laboratory.specimen.register` | form + CommandRunner | S A, E; R registration |
| `collectSpecimenLaboratory` | Specimen (optional accession and instant) | ALL `laboratory.specimen.collect` | form + CommandRunner | S A, E; R custody |
| `handoverSpecimenLaboratory` | Specimen | ALL `laboratory.specimen.handover` | form + CommandRunner | S A, E; R custody |
| `transferSpecimenLaboratory` | Specimen | ALL `laboratory.specimen.handover` | form + CommandRunner | S A, E; R custody |
| `receiveSpecimenLaboratory` | Specimen (exact accession required) | ALL `laboratory.specimen.receive` | form + CommandRunner | S A, E; R receipt |
| `evaluateSpecimenLaboratory` | Specimen (explicit decision; reason for a rejection) | ALL `laboratory.specimen.evaluate` | form + confirmation dialog | S A, E; R rejection, acceptance |
| `replaceSpecimenLaboratory` | Specimen (rejected; new accession) | ALL `laboratory.specimen.replace` | form + confirmation dialog | S E; R replacement |
| `assignProcessingLaboratory` | Item (technician identifier; explicit replacement) | ALL `laboratory.processing.assign` | form + CommandRunner | S F; R assignment |
| `respondAssignmentLaboratory` | Item (the offered technician) | ALL `laboratory.processing.accept` | accept: CommandRunner; decline: confirmation dialog | S F; R accept, decline |
| `prepareProcessingLaboratory` | Processing (specimen of the item; optional analyzer identifier) | ALL `laboratory.processing.execute` | form + CommandRunner | S G (reserve rights, eligibility); R preparation |
| `startProcessingLaboratory` | Processing (run card) | ALL `laboratory.processing.execute` | CommandRunner | S A, G; R start |
| `cancelPreparationLaboratory` | Processing (run card) | ALL `laboratory.processing.execute` | confirmation dialog | S G; R cancellation of a preparation |
| `finishProcessingLaboratory` | Processing (run card; not offered while an interruption is required) | ALL `laboratory.processing.execute` | confirmation dialog | S A, G; R finish |
| `recordInterruptionLaboratory` | Processing (run card, `INTERRUPTION_REQUIRED` only) | ALL `laboratory.processing.execute` | confirmation dialog | S G; R interruption |
| `recordResultLaboratory` | Results (exact decimal text, configured choices) | ALL `laboratory.result.record` | form + CommandRunner | S A, D; R record with a comma |
| `submitResultLaboratory` | Results (version card) | ALL `laboratory.result.record` | CommandRunner | S A, F; R submission |
| `verifyResultLaboratory` | Results (approve; reject with an explicit reason) | ALL `laboratory.result.verify` | confirmation dialog | S F (author refused); R approval, rejection |
| `releaseResultLaboratory` | Results (explicit `important` and policy; unspecified omits the key) | ALL `laboratory.result.release` | form + confirmation dialog | S B, C; R release (unspecified, required) |
| `correctResultLaboratory` | Results (after a release; explicit reason; the exact effective release) | ALL `laboratory.result.correct` | form + confirmation dialog | S C; R correction |
| `acknowledgeResultLaboratory` | Releases (effective, unacknowledged release only) | ALL `laboratory.result.acknowledge` | confirmation dialog | S B, C, R (lost response); UI acknowledgement, stale version |

## D Radiology (38)

Route prefix `/radiology`. The fixed screens are `/radiology` (orders), `/radiology/catalog`, `/radiology/create`, `/radiology/catalog-admin` and `/radiology/revisions/[revisionId]`. Order routes live under `/radiology/orders/[orderId]` (`…/history`, `…/releases`); item routes under `…/items/[itemId]` (`…/schedule` is the scheduling form, `…/report` the report, `…/schedules/[scheduleId]` one schedule).

Test evidence for this section:

- **S** `src/features/radiology/radiology-scenarios.test.ts`. § Z: each of the 38 operations answered 2xx. § L: 403 for every missing code — 35 single `ALL` codes, two pairs, one `ANY` pair.
- **U** `radiology-units.test.ts`.
- **UI** `radiology-ui.test.tsx`.
- **R** `radiology-render.test.tsx`.

Perspectives come from operation codes and from returned context: the Care team, the radiology department, the offered operator and the assigned author. Role names are never used (`RADIOLOGY_LIFECYCLE.md` § 5). Every command carries the ORDER `version` as last read; catalog commands carry the TYPE version.

| operationId | Screen / route | Codes | Mutation UI | Evidence |
|---|---|---|---|---|
| `readRadiologyOrders` | Orders `/radiology` (department and encounter filters, sent only when valid) | ALL `radiology.request.read` | — | S M (231 orders, 3 pages; cursor bound to filters and actor); UI list, filter, chooser |
| `readRadiologyOrder` | Order `/radiology/orders/[orderId]` (header of every order screen; re-read before consequential acts) | ALL `radiology.request.read` | — | S all; UI loading, error + retry, not found |
| `readRadiologyItems` | Order (items); Item, Schedule form, Schedule, Report (the item of the path) | ALL `radiology.request.read` | — | S all; UI order; R item flows |
| `readRadiologyPreparation` | Schedule (requirements, latest evidence, clearance, arrival) | ALL `radiology.request.read` | — | S A, E; R preparation, clearance, arrival |
| `readRadiologyCatalog` | Catalog `/radiology/catalog`; Create (types); Catalog administration (active types) | ALL `radiology.catalog.read` | — | S C; R creation, catalog list, deactivation |
| `readRadiologyRevision` | Revision `/radiology/revisions/[revisionId]` (linked from the catalog and the item) | ALL `radiology.catalog.read` | — | S C; UI denied deep link; R revision (requirements, none, not found) |
| `configureExaminationRadiology` | Catalog administration (new type at version 0, explicit `active`; deactivation of a listed type) | ALL `radiology.catalog.manage` | form + CommandRunner; deactivation: confirmation dialog | S C; R configuration, deactivation |
| `publishExaminationRadiology` | Catalog administration (label, modality, duration, category–capability pair, specialization, study requirement, requirements) | ALL `radiology.catalog.manage` | form + confirmation dialog | S C; R publication |
| `createOrderRadiology` | Create `/radiology/create` (four identifiers, explicit types and priority) | ALL `radiology.request.create` | form + CommandRunner | S A, C, I; R creation |
| `reviewItemRadiology` | Item (accept; reject with an explicit reason) | ALL `radiology.request.review` | accept: CommandRunner; reject: form + confirmation dialog | S A; R review, rejection |
| `cancelItemRadiology` | Item (explicit reason) | ALL `radiology.request.cancel` | form + confirmation dialog | S A, D; R cancellation |
| `closeOrderRadiology` | Order | ALL `radiology.request.complete` | confirmation dialog | S A; R closure |
| `assignOperatorRadiology` | Item (staff identifier; explicit replacement; the returned assignment identifier is shown) | ALL `radiology.examination.assign` | form + CommandRunner | S A; R offer |
| `respondAssignmentRadiology` | Item (the offered operator enters the assignment identifier) | ALL `radiology.examination.accept` | accept: CommandRunner; decline: confirmation dialog | S A; R accept |
| `assignReporterRadiology` | Item (staff identifier) | ALL `radiology.report.assign` | form + CommandRunner | S A, F; R reporter |
| `readRadiologySchedules` | Item (schedules); Schedule (located in the item's pages, at most 10; scan limit stated) | ALL `radiology.history.read` | — | S D; U scan limit; UI scan limit vs not in item |
| `readRadiologyCandidates` | Schedule form (projection for the typed room and instant) | ALL `radiology.equipment.reserve` | — | S D; R scheduling |
| `scheduleExamRadiology` | Schedule form `…/items/[itemId]/schedule` (room, hospital wall time, explicit candidate) | ALL `radiology.schedule.create`, `radiology.equipment.reserve` | form + CommandRunner | S A, D; R scheduling |
| `rescheduleExamRadiology` | Schedule form (names the previous schedule) | ALL `radiology.schedule.reschedule`, `radiology.equipment.reserve` | form + confirmation dialog | S D, T; R reschedule |
| `cancelScheduleRadiology` | Schedule (cancel; missed from `MISSED_PENDING`) | ALL `radiology.schedule.reschedule` | confirmation dialog | S D, E, R; R cancellation of a schedule |
| `recordPreparationRadiology` | Schedule (explicit requirement and readiness) | ALL `radiology.preparation.record` | form + CommandRunner | S A, E; R preparation |
| `recordClearanceRadiology` | Schedule (explicit decision) | ALL `radiology.examination.authorize` | form + confirmation dialog | S A, E; R clearance |
| `confirmArrivalRadiology` | Schedule (the order's patient and encounter, the scheduled room) | ALL `radiology.arrival.confirm` | confirmation dialog | S A, E, T; R arrival |
| `readRadiologyTransportLinks` | Schedule (legs, linked and effective plan revisions, phase; a changed revision is stated) | ALL `radiology.history.read` | — | S T; R transport link |
| `linkTransportRadiology` | Schedule (transport request identifier, explicit leg) | ALL `radiology.transport.coordinate` | form + CommandRunner | S T; R transport link |
| `startExamRadiology` | Schedule (not offered while `REVIEW_REQUIRED`) | ALL `radiology.examination.execute` | confirmation dialog | S A, E, T; UI REVIEW_REQUIRED; R start |
| `endExamRadiology` | Schedule (complete; interrupt only while `INTERRUPTION_REQUIRED`) | ALL `radiology.examination.complete` | confirmation dialog | S A, E; UI INTERRUPTION_REQUIRED; R completion |
| `readRadiologyStudies` | Schedule (study metadata); Report (explicit study reference) | ALL `radiology.study.register` | — | S F; R study, record |
| `registerStudyRadiology` | Schedule (source system, accession, optional external identifier and UID; metadata only) | ALL `radiology.study.register` | form + CommandRunner | S A, F; R study |
| `readRadiologyVersions` | Report `…/items/[itemId]/report` (all versions; truncated after 10 pages, record / correct withheld) | ANY `radiology.report.record`, `radiology.report.verify` | — | S F; U truncation; UI truncated history; R report |
| `recordReportRadiology` | Report (narrative exactly as typed, explicit study) | ALL `radiology.report.record` | form + CommandRunner | S A, F; R record |
| `submitReportRadiology` | Report (version card) | ALL `radiology.report.record` | CommandRunner | S A, F; R submission |
| `verifyReportRadiology` | Report (approve; reject with an explicit reason) | ALL `radiology.report.verify` | confirmation dialog | S F (author refused); R approval, rejection |
| `releaseReportRadiology` | Report (explicit `important`) | ALL `radiology.report.release` | form + confirmation dialog | S A, F; R release |
| `correctReportRadiology` | Report (after a release; explicit reason; the exact effective release) | ALL `radiology.report.correct` | form + confirmation dialog | S F; UI superseded; R correction |
| `readRadiologyReleases` | Releases `…/releases` (narrative exactly as returned; `includeHistory` only when chosen) | ALL `radiology.report.read.released` | — | S A, F; UI releases, superseded |
| `acknowledgeReportRadiology` | Releases (effective release the reader has not acknowledged) | ALL `radiology.report.acknowledge` | confirmation dialog | S A, F, R (lost response); UI acknowledgement, stale version |
| `readRadiologyHistory` | History `…/history` | ALL `radiology.history.read` | — | S A; UI history |

## E Pharmacy (45)

Route prefix `/pharmacy`. The fixed screens are `/pharmacy` (home chooser and requests), `/pharmacy/catalog`, `/pharmacy/catalog-admin`, `/pharmacy/create`, `/pharmacy/stock` and `/pharmacy/revisions/[revisionId]`. Stock routes are `/pharmacy/locations/[locationId]` and `…/lots/[batchId]`. Request routes live under `/pharmacy/requests/[requestId]` (`…/history`, `…/handovers/[handoverId]`); item routes under `…/items/[itemId]` (`…/preparation` is the preparation, verification and issue screen).

Test evidence for this section:

- **S** `src/features/pharmacy/pharmacy-scenarios.test.ts` (REAL typed client + MOCK services backend). § Z: each of the 45 operations answered 2xx. § L: 403 for every missing code — 43 single `ALL` codes, one `ALL` pair (`correctItemPharmacy`) and one `ANY` pair (`readPharmacyLocations`).
- **U** `pharmacy-units.test.ts` (this section is checked by its last case).
- **UI** `pharmacy-ui.test.tsx` and **R** `pharmacy-render.test.tsx`.

Execution status (2026-12-08 cloud session): **S** and **U** were executed with a scratch esbuild runner and a Jest-compatible shim, not with Jest (npm registry unreachable; see `IMPLEMENTATION_LEDGER.md` § P16.08-E). **UI** and **R** need `@testing-library/react-native` and expo-router and are **NOT TESTED** until the local gate runs them.

Perspectives come from operation codes and from returned context: the Care team of the encounter, the pharmacy department, the offered pharmacist, the named receiver, and the preparer, counter or restriction recorder of this session. Role names are never used (`PHARMACY_LIFECYCLE.md` § 5). Request and item commands carry the REQUEST `version` as last read; stock commands carry the lot's `balanceVersion` or `safetyGeneration`; catalog commands carry the product version.

| operationId | Screen / route | Codes | Mutation UI | Evidence |
|---|---|---|---|---|
| `readPharmacyUnits` | Catalog `/pharmacy/catalog`; Catalog administration; unit choice on Create, Receive, Transfer and Disposal | ALL `pharmacy.catalog.read` | — | S C, I; U screens |
| `configureUnitPharmacy` | Catalog administration `/pharmacy/catalog-admin` (unit form) | ALL `pharmacy.catalog.manage` | form + PhRunner | S C, L |
| `readPharmacyCatalog` | Catalog `/pharmacy/catalog`; Create (product choice) | ALL `pharmacy.catalog.read` | — | S C, M |
| `configureProductPharmacy` | Catalog administration (product form; typed code and version, INT-65) | ALL `pharmacy.catalog.manage` | form + PhRunner | S C, L |
| `publishProductPharmacy` | Catalog administration (revision form) | ALL `pharmacy.catalog.manage` | form + PhRunner | S C |
| `readPharmacyRevision` | Revision `/pharmacy/revisions/[revisionId]`; Catalog (row detail) | ALL `pharmacy.catalog.read` | — | S C, I |
| `readPharmacyConversions` | Revision (conversions); Create (units of the chosen revision) | ALL `pharmacy.catalog.read` | — | S C, X |
| `readPharmacyLocations` | Stock `/pharmacy/stock` (typed department, INT-64); Item (reservation location); Handover (return location) | ANY `pharmacy.inventory.read`, `pharmacy.stock.location.manage` | — | S C, S, L (ANY pair) |
| `configureLocationPharmacy` | Stock (location form) | ALL `pharmacy.stock.location.manage` | form + PhRunner | S C |
| `registerBatchPharmacy` | Stock (lot registration form) | ALL `pharmacy.batch.register` | form + PhRunner | S S, Q |
| `readPharmacyAvailability` | Location `/pharmacy/locations/[locationId]` (server classification and quantities as returned); Lot (bounded `lotLookup`, 10 × 99) | ALL `pharmacy.inventory.read` | — | S S, Q, I, M (scan limit vs not found); U lot scan |
| `receiveStockPharmacy` | Location (receive form) | ALL `pharmacy.inventory.receive` | form + PhRunner | S S, X |
| `transferStockPharmacy` | Lot `…/lots/[batchId]` (transfer; typed destination, INT-68) | ALL `pharmacy.inventory.transfer` | form + confirmation | S S |
| `recordDisposalPharmacy` | Lot (disposal) | ALL `pharmacy.inventory.dispose` | form + confirmation | S S |
| `readPharmacyLedger` | Location (ledger); Lot (ledger of the lot) | ALL `pharmacy.inventory.read` | — | S A, S, H, R, I (immutable entries) |
| `readPharmacyReconciliation` | Location (reconciliation; consistency as returned) | ALL `pharmacy.inventory.read` | — | S S |
| `readPharmacyCounts` | Location (counts); Lot (counts of the lot) | ALL `pharmacy.inventory.read` | — | S S |
| `recordCountPharmacy` | Lot (count form) | ALL `pharmacy.inventory.reconcile` | form + PhRunner | S S |
| `approveCountPharmacy` | Lot counts (approval of a count NOT recorded in this session) | ALL `pharmacy.inventory.adjust` | confirmation dialog | S S (recorder refused 403); U approveOffered |
| `readPharmacyRestrictions` | Lot (restrictions, active and cleared) | ALL `pharmacy.inventory.read` | — | S S |
| `restrictBatchPharmacy` | Lot (quarantine, recall and other restriction reasons; current `safetyGeneration`) | ALL `pharmacy.batch.restrict` | form + confirmation | S S, Q, M |
| `clearRestrictionPharmacy` | Lot restrictions (clearance of a restriction NOT recorded in this session) | ALL `pharmacy.batch.restriction.clear` | form + confirmation | S S (stale generation refused locally; recorder 403; cleared 409); U clearOffered |
| `readPharmacyRequests` | Home `/pharmacy` (requests; department and encounter filters, sent only when valid) | ALL `pharmacy.request.read` | — | S R, I, M (pages of 99) |
| `readPharmacyRequest` | Request `/pharmacy/requests/[requestId]` (header of every request screen; re-read before consequential acts) | ALL `pharmacy.request.read` | — | S all; S I (404 outside the Care and Pharmacy contexts) |
| `createRequestPharmacy` | Create `/pharmacy/create` (catalog product, unit of the revision, exact quantity text) | ALL `pharmacy.request.create` | form + PhRunner | S C, R, I |
| `readPharmacyItems` | Request (items); Item, Preparation (the item of the path) | ALL `pharmacy.request.read` | — | S A, H, R, I |
| `readPharmacyHistory` | History `…/history`; Request (recent events) | ALL `pharmacy.history.read` | — | S I |
| `closeRequestPharmacy` | Request (closure only when every item is cancelled or issued with a recorded receipt) | ALL `pharmacy.request.complete` | confirmation dialog | S A, H, I; U closeOffered |
| `reviewItemPharmacy` | Item `…/items/[itemId]` (review decision and reason) | ALL `pharmacy.request.review` | form + confirmation | S A, R |
| `correctItemPharmacy` | Item (correction: replacement line) | ALL `pharmacy.request.create`, `pharmacy.request.cancel` | form + confirmation | S A, L (ALL pair) |
| `cancelItemPharmacy` | Item (cancellation with reason) | ALL `pharmacy.request.cancel` | confirmation dialog | S A, H |
| `addDependencyPharmacy` | Item (dependency on another item of the request) | ALL `pharmacy.request.review` | form + PhRunner | S A |
| `assignItemPharmacy` | Item (assignment to a pharmacist) | ALL `pharmacy.request.assign` | form + PhRunner | S A, R |
| `respondAssignmentPharmacy` | Item (accept or decline the offer of this session; assignment id as offered, INT-60) | ALL `pharmacy.request.accept` | PhRunner; decline confirmed | S A |
| `reserveStockPharmacy` | Item (ask the server to reserve at a location; server FEFO; `allowPartial` explicit) | ALL `pharmacy.stock.reserve` | PhRunner | S A, Q |
| `releaseStockPharmacy` | Item (release of the active reservations) | ALL `pharmacy.stock.release` | confirmation dialog | S A, Q, V |
| `readPharmacyAllocations` | Item (allocations as returned; bounded `allAllocations`, 10 × 99; truncated → preparation withheld, `ph-prepare-scan-limit`) | ALL `pharmacy.request.read` | — | S A, Q, M; U allocation scan |
| `prepareItemPharmacy` | Preparation `…/items/[itemId]/preparation` (names the returned ACTIVE reservations only) | ALL `pharmacy.preparation.record` | form + confirmation | S A, Q, V; U reservationsToPrepare |
| `readPharmacyPreparations` | Preparation (preparations as returned) | ALL `pharmacy.history.read` | — | S A, V |
| `verifyPreparationPharmacy` | Preparation (independent verification; never offered for a preparation of this session) | ALL `pharmacy.preparation.verify` | form + confirmation | S A, V (preparer refused 403), R; U verifyOffered |
| `issueItemPharmacy` | Preparation (issue of the verified preparation to a named receiver) | ALL `pharmacy.handover.issue` | form + confirmation | S A, Q, V, H, R |
| `readPharmacyHandover` | Handover `…/handovers/[handoverId]`; Request, Item and Preparation (links) | ALL `pharmacy.history.read` | — | S A, H, I |
| `readPharmacyHandoverLines` | Handover (issued lines and returned quantities as returned) | ALL `pharmacy.history.read` | — | S A, H |
| `confirmHandoverPharmacy` | Handover (receipt by the named receiver only; accepted or discrepancy; receipt ≠ administration) | ALL `pharmacy.handover.receive` | form + confirmation | S A, H; U confirmOffered |
| `recordReturnPharmacy` | Handover lines (return to a quarantine location only) | ALL `pharmacy.return.record` | form + confirmation | S A, H; U returnOffered |
