# P14.02 — Menaxhimi i pajisjeve dhe mirëmbajtjes

## Katalogu teknik i pranimit

- EQ-MNT-01 — Production Equipment and Maintenance Management module.
- EQ-MNT-02 — Authorized canonical equipment registration and retrieval.
- EQ-MNT-03 — Equipment classification, location and operational lifecycle integrity.
- EQ-MNT-04 — Authoritative equipment eligibility and availability.
- EQ-MNT-05 — Exclusive equipment reservation and concurrent allocation protection.
- EQ-MNT-06 — Internal Transport and canonical asset integration.
- EQ-MNT-07 — Authorized equipment assignment, release and responsibility integrity.
- EQ-MNT-08 — Authorized fault reporting and historical evidence.
- EQ-MNT-09 — Operational restriction and active-use responsibility protection.
- EQ-MNT-10 — Authorized corrective maintenance request management.
- EQ-MNT-11 — Maintenance personnel assignment and acceptance.
- EQ-MNT-12 — Authorized repair execution and completion evidence.
- EQ-MNT-13 — Independent verification and self-approval prevention.
- EQ-MNT-14 — Verification rejection and corrective-maintenance lifecycle.
- EQ-MNT-15 — Authoritative return-to-service determination.
- EQ-MNT-16 — Preventive maintenance scheduling and duplicate-safe occurrence generation.
- EQ-MNT-17 — Authorized equipment, reservation and maintenance history.
- EQ-MNT-18 — Contextual authorization, privacy and hospital isolation.
- EQ-MNT-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity.
- EQ-MNT-20 — Production API, OpenAPI, complete regression and P14.03 handoff.

Kriteret `EQ-MNT-01`–`EQ-MNT-20` janë kriteret inxhinierike të P14.02. Gjurmueshmëria e kërkesave historike `MT-01`–`MT-13` dokumentohet veçmas.


## Boshllëqet e riprodhuara dhe migrimi

Në bazën prej 36 migrimesh, principalit `hospitalflow_runtime` iu refuzua leximi direkt i nëntë tabelave për regjistrin, historikun dhe oraret. `discover`, `history`, `maintenance_queue` dhe `read_reservation_schedule` ruanin autorizimin ekzistues, por nuk kishin pozicion faqeje dhe disa burime mungonin nga projeksionet. OpenAPI i INT-01 kishte zero operacione nën `/api/v1/hospitals/equipment/`. Një aset i regjistruar u kthye me `UNKNOWN` dhe `available=false`. Tekniku i departamentit tjetër mori zero rreshta nga `discover`.

Me të njëjtin principal, administratori planifikoi dhe konfirmoi një slot mirëmbajtjeje. Tekniku i pranuar nisi punën dhe regjistroi evidencë, por inspektimi u refuzua me SQLSTATE `42501` sepse rreshti i slotit ruante identitetin e planifikuesit. Migrimi `20261207100000_integrate_equipment_maintenance_management_contracts` ruan atë identitet dhe pranon inspektimin e slotit aktiv të mirëmbajtjes vetëm nga tekniku i caktimit aktual të pranuar. Për inspektimet e pavarura dhe rezervimet e menjëhershme, kontrolli i mbajtësit ruan kuptimin ekzistues. Testimi përdor PostgreSQL 18 në loopback dhe të dhëna sintetike.

Migrimi shton shtatë projeksione të kufizuara. Ato kanë `SECURITY DEFINER`, `search_path = pg_catalog, pg_temp` dhe leje `EXECUTE` për runtime. Pronarët, grantet e funksioneve ekzistuese, RLS, kufizimet GiST dhe indekset e rezervimit ruhen. Korrigjimi zëvendëson vetëm trupin e `record_inspection` duke ruajtur signaturën dhe ACL-në e tij. SHA-256 `323dda28e4d9c16a816f1cb5148c25c8867d4067cc8679684015800cba004e57`.

## Inventari HTTP dhe SQL

Rrënja HTTP është `/api/v1/hospitals/equipment`. Emrat SQL i përkasin `hospitalflow_equipment`. Leximet me kursor kthejnë `data` dhe `meta.pagination.nextCursor`. Limiti maksimal i faqes është 100 dhe SQL lexon deri në 101 për të përcaktuar vazhdimin. Kursori nënshkruhet me subjektin, spitalin, anëtarësinë, koleksionin, rendin dhe filtrat. Katalogu i kategorive ka deri në 7 zëra dhe checklistat deri në 64 zëra. Leximet e tyre kanë projeksion të fundëm.

| Metoda dhe rruga | OperationId | PostgreSQL | Lejet |
| --- | --- | --- | --- |
| `GET /categories` | `listEquipmentCategories` | `category_catalog` | `equipment.asset.read` |
| `GET /categories/{categoryId}/checklist` | `getEquipmentChecklist` | `category_catalog`, `checklist` | `equipment.asset.read` |
| `GET /assets` | `listEquipmentAssets` | `read_management_assets` | `equipment.asset.read` |
| `GET /assets/{assetId}` | `getEquipmentAsset` | `read_management_assets` | `equipment.asset.read` |
| `GET /assets/{assetId}/reservations` | `listEquipmentReservations` | `read_management_reservations` | `equipment.asset.read` |
| `GET /assets/{assetId}/history` | `listEquipmentAssetHistory` | `read_management_asset_history` | `maintenance.history.read` |
| `GET /maintenance` | `listEquipmentMaintenanceRequests` | `read_management_work` | `maintenance.history.read` |
| `GET /maintenance/{requestId}` | `getEquipmentMaintenanceRequest` | `read_management_work` | `maintenance.history.read` |
| `GET /maintenance/{requestId}/history` | `listEquipmentMaintenanceHistory` | `read_management_work_history` | `maintenance.history.read` |
| `GET /departments/{departmentId}/workers` | `listEquipmentMaintenanceWorkers` | `read_management_workers` | `maintenance.task.assign` |
| `GET /assets/{assetId}/preventive-schedule` | `getEquipmentPreventiveSchedule` | `read_management_preventive` | `maintenance.schedule.manage` |
| `GET /preventive-schedules/{scheduleId}/revisions` | `listEquipmentPreventiveScheduleRevisions` | `read_management_preventive` | `maintenance.schedule.manage` |
| `GET /preventive-schedules/{scheduleId}/occurrences` | `listEquipmentPreventiveOccurrences` | `read_management_preventive` | `maintenance.schedule.manage` |
| `POST /categories` | `configureEquipmentCategory` | `configure_category` | `equipment.catalog.manage` |
| `POST /assets` | `registerEquipmentAsset` | `register_asset` | `equipment.asset.register` |
| `POST /assets/{assetId}/steward` | `assignEquipmentSteward` | `assign_steward` | `equipment.asset.manage` |
| `POST /assets/{assetId}/location` | `relocateEquipmentAsset` | `relocate` | `equipment.location.manage` |
| `POST /assets/{assetId}/activation` | `setEquipmentActivation` | `set_activation` | `equipment.asset.manage` |
| `POST /assets/{assetId}/retire` | `retireEquipmentAsset` | `retire` | `equipment.asset.retire` |
| `POST /assets/{assetId}/reservations` | `reserveEquipmentAsset` | `reserve` | `equipment.reservation.manage` ose `equipment.inspection.record` sipas qëllimit |
| `POST /assets/{assetId}/reservations/{reservationId}/release` | `releaseEquipmentReservation` | `release` | `equipment.reservation.manage` ose `equipment.inspection.record` sipas qëllimit |
| `POST /assets/{assetId}/defects` | `reportEquipmentDefect` | `report_defect` | `equipment.defect.report` |
| `POST /assets/{assetId}/restrictions` | `restrictEquipmentAsset` | `restrict_asset` | `equipment.restriction.manage` |
| `POST /categories/{categoryId}/checklist-revisions` | `publishEquipmentChecklist` | `publish_checklist` | `equipment.catalog.manage` |
| `POST /assets/{assetId}/inspections` | `recordEquipmentInspection` | `record_inspection` | `equipment.inspection.record` |
| `POST /assets/{assetId}/return-to-service` | `restoreEquipmentService` | `restore_service` | `equipment.service.restore` |
| `POST /maintenance` | `createEquipmentMaintenanceRequest` | `create_maintenance` | `maintenance.request.create` |
| `POST /maintenance/{requestId}/assignments` | `assignEquipmentMaintenanceWorker` | `assign_task` | `maintenance.task.assign` |
| `POST /maintenance/{requestId}/assignments/{assignmentId}/response` | `respondToEquipmentMaintenanceAssignment` | `respond_assignment` | `maintenance.task.accept` |
| `POST /maintenance/{requestId}/priority` | `setEquipmentMaintenancePriority` | `set_priority` | `maintenance.priority.manage` |
| `POST /maintenance/{requestId}/start` | `startEquipmentMaintenance` | `start_maintenance` | `maintenance.task.execute` |
| `POST /maintenance/{requestId}/work-records` | `recordEquipmentMaintenanceWork` | `record_work` | `maintenance.work.record` |
| `POST /maintenance/{requestId}/submissions` | `submitEquipmentMaintenance` | `submit_maintenance` | `maintenance.task.submit` |
| `POST /maintenance/{requestId}/submissions/{submissionId}/verification` | `verifyEquipmentMaintenance` | `verify_repair` | `maintenance.task.verify` |
| `POST /maintenance/{requestId}/finish` | `finishEquipmentMaintenance` | `finish_maintenance` | `maintenance.request.close` |
| `POST /maintenance/{requestId}/plans` | `planEquipmentMaintenance` | `plan_maintenance_slot` | `equipment.maintenance.schedule` |
| `POST /maintenance/{requestId}/plans/{reservationId}/decision` | `decideEquipmentMaintenancePlan` | `change_maintenance_slot` | `equipment.maintenance.schedule` |
| `POST /assets/{assetId}/preventive-schedule` | `configureEquipmentPreventiveSchedule` | `configure_schedule` | `maintenance.schedule.manage` |
| `POST /preventive-schedules/{scheduleId}/occurrences` | `generateEquipmentPreventiveOccurrence` | `generate_due` | `maintenance.schedule.manage` |

Komandat përdorin `Idempotency-Key` dhe ruajnë identifikuesin e rezultatit nga rutina native. `version` lidhet me asetin, kategorinë, kërkesën ose revizionin e orarit sipas burimit që ndryshon. Publikimi i checklistës përdor revizionin e fundit të checklistës. Regjistrimi i asetit krijon identitetin fillestar pa version hyrës. `configure_category` dhe `configure_schedule` përdorin versionin zero për krijimin. Një konflikt kthen përgjigjen standarde të API-së. Një rezultat i paqartë i commit-it përdor kontratën ekzistuese `TRANSACTION_OUTCOME_UNKNOWN`.

## Identiteti, disponueshmëria dhe përgjegjësia

`hospitalflow_equipment.assets.id` është identifikuesi kanonik, përfshirë asetet e importuara nga `hospitalflow_transport.equipment_refs`. Kategoria, aftësitë, departamenti kujdestar dhe topologjia e vendndodhjes vijnë nga bazat ekzistuese. Leximet dallojnë `lifecycle`, `technicalCondition`, flamurin `operationalEnabled`, `eligible`, rezervimin e papërfunduar dhe `available`. Pamja `available` del nga `eligible` dhe mungesa e një rezervimi të papërfunduar. Rezervimi referon rreshtin e njëjtë dhe PostgreSQL riverifikon kushtet gjatë shkrimit.

Rezervimet e API-së Equipment kanë qëllim `OPERATIONS` ose `INSPECTION`. Lirimi i tyre kërkon mbajtësin dhe versionin aktual. Transporti ruan referencën kanonike dhe mbajtjen nga komanda e vet. Kushti unik për okupimin aktiv dhe përjashtimi GiST për intervalet ruajnë mbajtjet dhe zgjatjet reale. Një mbajtje e planifikuar për mirëmbajtje ruan autorin dhe datën e planifikimit. Aktivizimi kërkon konfirmim, dritaren e planit dhe caktimin e pranuar. Anulimi ose shënimi `MISSED` përdor veprimin e autorit të domenit.

Raportimi i defektit dhe kufizimi rrisin versionin dhe gjeneratën e sigurisë. Mbajtja aktive vazhdon me të njëjtën përgjegjësi. Për përdorimet ndërmjet domeneve, ngjarja native e vëmendjes vazhdon te pronari i kontekstit. Leximet e rezervimeve japin qëllimin, fazën, kohët dhe nëse mund ta identifikojë mbajtjen vetjake. Identifikuesit e kërkesave klinike dhe të stafit tjetër përjashtohen nga ato përgjigje.

## Mirëmbajtja, verifikimi dhe parandalimi

Mirëmbajtja lidh asetin me kërkesën dhe detyrën Shared Workflow. Një kërkesë `CORRECTIVE` kërkon defektin e pazgjidhur të të njëjtit aset. Një kërkesë `INSPECTION` përdor të njëjtin lifecycle të autorizuar pa fushë defekti. Stafi i kualifikuar gjendet në departamentin përkatës, me rol aktiv dhe autorizim të vlefshëm. Oferta dhe versioni i detyrës administrohen nga komanda native. Pranimi i teknikut, fillimi me mbajtje ekskluzive, regjistrimi i punës, inspektimi dhe dorëzimi ruajnë tentativën. Refuzimi i pavarur ruan evidencën dhe arsyen, rrit tentativën dhe mban përgjegjësinë aktive. Miratimi i pavarur vendos `VERIFIED`. Mbyllja e autorizuar liron përdorimin e mirëmbajtjes. `restore_service` kërkon inspektimin aktual pozitiv, revizionin e zbatueshëm, defektet e zgjidhura dhe përfundimin e punës kur evidenca vjen nga mirëmbajtja.

`configure_schedule` ruan zonën IANA të spitalit në revizionin e orarit. Gjenerimi manual e interpreton `dueDate` në atë zonë, kontrollon intervalin gjysmë të hapur `[startDate,endDate)`, hapin `intervalDays`, revizionin aktual dhe aktivizimin. Kufizimi për orarin dhe datën bashkon thirrjet konkurruese në të njëjtën kërkesë. Ekzekutimi në sfond mbetet i shtyrë.

## Kërkesat origjinale MT-01–MT-13

Titujt më poshtë vijnë nga seksioni i gjurmueshmërisë së paketës P02.10.03. Evidenca historike e databazës është dokumentuar edhe te [baza e pajisjeve](equipment-and-maintenance.md#gjurmueshmëria-mt-01mt-13).

| Kërkesa | HTTP | SQL | Prova P14.02 |
| --- | --- | --- | --- |
| MT-01 — Register Hospital Equipment. | `POST /assets`, `GET /assets/{assetId}` | `register_asset`, `read_management_assets` | A |
| MT-02 — Report Equipment Defect. | `POST /assets/{assetId}/defects` | `report_defect` | D, I |
| MT-03 — Create Maintenance Request. | `POST /maintenance` | `create_maintenance`, `open_work` | D, E |
| MT-04 — Manage Authorized Maintenance Priority. | `POST /maintenance/{requestId}/priority` | `set_priority`, `set_priority_internal` | E |
| MT-05 — Assign Maintenance Staff. | `POST /maintenance/{requestId}/assignments` | `assign_task` | E, I |
| MT-06 — Accept Maintenance Task. | `POST /maintenance/{requestId}/assignments/{assignmentId}/response` | `respond_assignment` | D, E, I |
| MT-07 — Mark Equipment Out of Service. | `POST /assets/{assetId}/restrictions` | `restrict_asset`, `record_restriction` | D |
| MT-08 — Start Repair. | `POST /maintenance/{requestId}/start` | `start_maintenance`, `acquire`, `activate_slot` | D, E |
| MT-09 — Record Maintenance Work. | `POST /maintenance/{requestId}/work-records` | `record_work` | E, F |
| MT-10 — Verify Repair Completion. | `POST /maintenance/{requestId}/submissions/{submissionId}/verification` | `verify_repair`, `verify_task_internal` | F |
| MT-11 — Authorize Return to Service. | `POST /assets/{assetId}/return-to-service` | `restore_service` | F, H |
| MT-12 — Schedule Preventive Maintenance. | `POST /assets/{assetId}/preventive-schedule`, `POST /preventive-schedules/{scheduleId}/occurrences` | `configure_schedule`, `generate_due` | G |
| MT-13 — Review Equipment Maintenance History. | `GET /assets/{assetId}/history`, `GET /maintenance/{requestId}/history` | `read_management_asset_history`, `read_management_work_history` | D, E, F |

## Dorëzimi për P14.03 Laboratory

Identiteti i pajisjes është `assets.id`. Kategoria `LABORATORY_EQUIPMENT` dhe aftësia `SPECIMEN_PROCESSING` janë deklarime të regjistrit. Zgjedhja e pajisjes duhet të kontrollojë lejet Laboratory, kontekstin e kërkesës dhe përshtatshmërinë efektive, përfshirë gjendjen teknike, lejen operative dhe rezervimin. Pamjet e Equipment shërbejnë për inventar të autorizuar. `hospitalflow_laboratory.prepare_processing` përdor `laboratory.processing.execute` dhe `laboratory.equipment.reserve` kur ka aset. `equipment_version` verifikon departamentin kujdestar, kategorinë, aftësinë dhe versionin sipas revizionit të testit. `prepare_processing`, `start_processing` dhe `finish_processing` përdorin rezervimin kanonik `LABORATORY`. Ndryshimi i gjeneratës së sigurisë ose i versionit të kategorisë mund të kërkojë `INTERRUPTION_REQUIRED` në leximet e Laboratory. Kufizimet gjatë përdorimit kanë ngjarjet e vëmendjes për domenin pronar. Miratimi i punës dhe vendimi i kthimit në shërbim mbeten të veçantë nga kërkesa laboratorike.

Evidenca sintetike verifikon logjikën e kontratave. Përshtatshmëria fizike, procedurat institucionale dhe ndërveprimi me pajisjet fizike kërkojnë verifikimin e autorizuar të domenit.


## Kontrollet e zbatimit

| Kontrolli | Zbatimi P14.02 |
| --- | --- |
| 1. Autentikimi | Guard-i Bearer verifikon identitetin përpara qasjes në modul. |
| 2. Spitali | `X-Hospital-Id` lidhet me profilin dhe anëtarësinë aktive në `HospitalContextService`. |
| 3. RBAC | Lejet efektive regjistrohen në metodën HTTP dhe kontrollohen përsëri në transaksion. |
| 4. Konteksti | SQL verifikon asetin, departamentin, caktimin, mbajtësin dhe aktorin e duhur për operacionin. |
| 5. Principali | Aplikacioni përdor `hospitalflow_runtime` dhe të njëjtën lidhje të kufizuar. |
| 6. RLS | Tabelat ruajnë politikat ekzistuese. Funksionet e reja kanë ACL dhe `search_path` fiks. |
| 7. DTO | Parametrat, query-t, trupat dhe rezultatet përdorin Zod strikt. |
| 8. SQL | Adapterët thërrasin vetëm SQL të fiksuar me parametra të lidhur. |
| 9. Projeksioni | Fushat e dhëna autorizohen sipas burimit. Historiku i rezervimeve kufizohet te metadata operative. |
| 10. Faqosja | Kursorët e nënshkruar lidhen me spitalin, aktorin, anëtarësinë, koleksionin dhe filtrat. |
| 11. Versioni | Komandat përdorin versionin autoritativ të burimit ose revizionit. |
| 12. Idempotenca | Komandat përdorin çelësin native dhe identifikuesin e mbajtur. Adapteri përdor `mutate(request, 'none', ...)`. |
| 13. Auditi | Veprimet dhe evidenca i përkasin transaksionit të shkrimit. |
| 14. Outbox | Prova me dështim të vonë vërteton rollback-un e shkrimeve, auditit, outbox-it dhe çelësit. |
| 15. Kontrata HTTP | `DocumentHttpOperation`, OpenAPI 3.1.2 dhe provat me përgjigje reale kontrollojnë metodat dhe skemat. |

## Matrica EQ-MNT-01–20

| Kriteri origjinal | Implementimi, HTTP dhe SQL | Lejet dhe konteksti | Prova pozitive | Prova negative, garancia ose kufizimi | Statusi |
| --- | --- | --- | --- | --- | --- |
| EQ-MNT-01 — Production Equipment and Maintenance Management module. | `EquipmentManagementModule` dhe 39 operacione nën `/api/v1/hospitals/equipment`. PostgreSQL përdor rutinat në inventar. | Bearer, kontrolli i spitalit dhe kërkesat efektive të secilës metodë. | Moduli ekzekutohet nga artefakti i kompiluar dhe përgjigjet kalojnë OpenAPI. [J](../../backend/test/database/equipment-management.db-spec.ts#L1612) | Rrugët e provës dhe Swagger publik japin 404. Kontrata mbulon validimin inxhinierik. | PASS |
| EQ-MNT-02 — Authorized canonical equipment registration and retrieval. | `POST /assets`, `GET /assets/{assetId}` → `register_asset`, `read_management_assets`. | `equipment.asset.register` për administratorin e autorizuar. `equipment.asset.read` për spitalin ose departamentin e asetit. | Regjistrimi dhe riprovimi marrin të njëjtin ID. Pajisja e importuar përpara migrimit ruan identitetin. [A](../../backend/test/database/equipment-management.db-spec.ts#L417) [Migrimi dhe ACL](../../backend/test/database/equipment-management.db-spec.ts#L324) | Trupi me spital të injektuar, aseti i huaj dhe departamenti tjetër refuzohen. [I](../../backend/test/database/equipment-management.db-spec.ts#L1420) | PASS |
| EQ-MNT-03 — Equipment classification, location and operational lifecycle integrity. | `POST /categories` dhe komandat `/steward`, `/location`, `/activation`, `/retire` → `configure_category`, `assign_steward`, `relocate`, `set_activation`, `retire`. | `equipment.catalog.manage`, `equipment.asset.manage`, `equipment.location.manage` dhe `equipment.asset.retire` sipas metodës. SQL kontrollon kujdestarinë dhe topologjinë. | Kategoria, aftësia, zhvendosja dhe pensionimi shfaqen te aseti. [A](../../backend/test/database/equipment-management.db-spec.ts#L417) | Topologjia e papajtueshme dhe riaktivizimi pas pensionimit refuzohen. Lokacioni Care ruan autoritetin mbi pacientin. | PASS |
| EQ-MNT-04 — Authoritative equipment eligibility and availability. | `GET /assets?onlyAvailable=true`, `GET /assets/{assetId}` → `read_management_assets`, `eligible`, `outstanding_reservation`. | `equipment.asset.read` dhe aseti i dukshëm në kontekstin aktual. | Aseti shfaqet i lirë vetëm pas inspektimit, lirimit dhe rikthimit të autorizuar. [B](../../backend/test/database/equipment-management.db-spec.ts#L582) | Gjendja UNKNOWN dhe kufizimi operacional e përjashtojnë disponueshmërinë. [Migrimi dhe ACL](../../backend/test/database/equipment-management.db-spec.ts#L324) [D](../../backend/test/database/equipment-management.db-spec.ts#L862) | PASS |
| EQ-MNT-05 — Exclusive equipment reservation and concurrent allocation protection. | `POST /assets/{assetId}/reservations`, `GET /assets/{assetId}/reservations` → `reserve`, `acquire`, `read_management_reservations`. | `equipment.reservation.manage` për `OPERATIONS` ose `equipment.inspection.record` për `INSPECTION`. SQL kyç asetin dhe kontrollon kufizimet. | Dy kërkesa konkurruese japin një rezervim dhe një ngjarje outbox. [B](../../backend/test/database/equipment-management.db-spec.ts#L582) | Kërkesa e dytë refuzohet. Rutinat e intervaleve ruajnë GiST dhe okupimin aktiv. [C](../../backend/test/database/equipment-management.db-spec.ts#L675) [Sloti i planifikuar](../../backend/test/database/equipment-management.db-spec.ts#L1317) | PASS |
| EQ-MNT-06 — Internal Transport and canonical asset integration. | `POST /internal-transport/requests/{requestId}/equipment-reservations` dhe kontrata Equipment → `hospitalflow_transport.reserve_equipment`, tabela kanonike dhe `reserve`. | `transport.equipment.reserve` për koordinatorin aktual dhe `equipment.reservation.manage` për operatorin e asetit. | Transporti dhe Equipment lexojnë të njëjtët identifikues të asetit dhe mbajtjes. [C](../../backend/test/database/equipment-management.db-spec.ts#L675) | Alokimet e papajtueshme refuzohen në të dy drejtimet. Lirimi kryhet nga domeni pronar. | PASS |
| EQ-MNT-07 — Authorized equipment assignment, release and responsibility integrity. | `POST /assets/{assetId}/reservations/{reservationId}/release` dhe mbyllja native e mirëmbajtjes → `release`, `finish_maintenance`. | Leja sipas qëllimit, mbajtësi aktual, caktimi sipas rastit dhe versioni. Mbyllja e mirëmbajtjes kërkon `maintenance.request.close`. | Mbajtësi liron rezervimin dhe riprovon të njëjtin rezultat. Mbyllja liron slotin e mirëmbajtjes. [B](../../backend/test/database/equipment-management.db-spec.ts#L582) [H](../../backend/test/database/equipment-management.db-spec.ts#L977) | Operimi nga mbajtësi tjetër dhe lirimi i një rezervimi Transport nga Equipment refuzohen. | PASS |
| EQ-MNT-08 — Authorized fault reporting and historical evidence. | `POST /assets/{assetId}/defects` dhe `GET /assets/{assetId}/history?kind=defect` → `report_defect`, `read_management_asset_history`. | `equipment.defect.report` në kontekstin e asetit. `maintenance.history.read` për leximin. | Raporti ruan asetin, ashpërsinë dhe evidencën historike. [D](../../backend/test/database/equipment-management.db-spec.ts#L862) | Departamenti tjetër refuzohet. Dështimi në outbox rikthen raportin dhe efektet. [I](../../backend/test/database/equipment-management.db-spec.ts#L1420) [I · rollback](../../backend/test/database/equipment-management.db-spec.ts#L1541) | PASS |
| EQ-MNT-09 — Operational restriction and active-use responsibility protection. | `POST /assets/{assetId}/restrictions` → `restrict_asset`, `record_restriction`. Fillimi përdor `start_maintenance`. | `equipment.restriction.manage` në kontekstin e asetit. Vetëm tekniku i caktuar mund të nisë punën. | Kufizimi ruan mbajtjen aktive dhe regjistron gjendjen IN_USE. Pas lirimit të autorizuar nis puna. [D](../../backend/test/database/equipment-management.db-spec.ts#L862) | Rezervimi i ri dhe fillimi pa lirimin e kërkuar refuzohen. Mbajtja aktive vazhdon para lirimit. | PASS |
| EQ-MNT-10 — Authorized corrective maintenance request management. | `POST /maintenance` dhe `GET /maintenance/{requestId}` → `create_maintenance`, `open_work`, `read_management_work`. | `maintenance.request.create` në departamentin e asetit dhe `maintenance.history.read` për leximin. | Kërkesa korrigjuese lidh defektin, asetin dhe detyrën Workflow. [E](../../backend/test/database/equipment-management.db-spec.ts#L977) | Kërkesa korrigjuese pa defekt refuzohet në DTO. SQL kontrollon defektin e pazgjidhur të të njëjtit aset. [Sloti i planifikuar](../../backend/test/database/equipment-management.db-spec.ts#L1317) | PASS |
| EQ-MNT-11 — Maintenance personnel assignment and acceptance. | `GET /departments/{departmentId}/workers`, `POST /maintenance/{requestId}/assignments` dhe `POST /maintenance/{requestId}/assignments/{assignmentId}/response` → `read_management_workers`, `assign_task`, `respond_assignment`. | `maintenance.task.assign` për administratorin, `maintenance.task.accept` për teknikun e ofertës. Teknikut i kërkohet departamenti dhe leja e ekzekutimit. | Caktimi i vlefshëm dhe pranimi ruhen me versionin e kërkesës. [E](../../backend/test/database/equipment-management.db-spec.ts#L977) | Puna dhe riprovimi nga tekniku i revokuar refuzohen. [I](../../backend/test/database/equipment-management.db-spec.ts#L1420) | PASS |
| EQ-MNT-12 — Authorized repair execution and completion evidence. | Komandat `/start`, `/work-records`, `/assets/{assetId}/inspections`, `/submissions` → `start_maintenance`, `record_work`, `record_inspection`, `submit_maintenance`. | `maintenance.task.execute`, `maintenance.work.record`, `equipment.inspection.record`, `maintenance.task.submit`. Kërkohen tekniku i pranuar, tentativa dhe sloti aktiv. | Regjistrohet evidenca e tentativës. Inspektimi i slotit të planifikuar autorizon teknikun e caktuar dhe ruan planifikuesin. [E](../../backend/test/database/equipment-management.db-spec.ts#L977) [Sloti i planifikuar](../../backend/test/database/equipment-management.db-spec.ts#L1317) | Tekniku i pacaktuar dhe evidenca jashtë mbajtjes ose revizionit të zbatueshëm refuzohen. | PASS |
| EQ-MNT-13 — Independent verification and self-approval prevention. | `POST /maintenance/{requestId}/submissions/{submissionId}/verification` → `verify_repair`, `verify_task_internal`. | `maintenance.task.verify` në departamentin e kërkesës. Verifikuesi ka identitet tjetër nga inspektori i evidencës. | Verifikuesi i pavarur miraton evidencën e dytë dhe gjendja bëhet VERIFIED. [F](../../backend/test/database/equipment-management.db-spec.ts#L977) | Vetëverifikimi refuzohet. Evidenca e dështuar bllokon miratimin. | PASS |
| EQ-MNT-14 — Verification rejection and corrective-maintenance lifecycle. | `POST .../verification` me REJECT dhe leximet `/history` → `verify_repair`, `read_management_work_history`. | `maintenance.task.verify` dhe verifikues aktual i veçantë. Teknikut të pranuar i kërkohet tentativa aktuale për korrigjimin. | Refuzimi ruan arsyen dhe inspektimin. Tentativa e dytë mban slotin dhe shton evidencë të re. [F](../../backend/test/database/equipment-management.db-spec.ts#L977) | Miratimi i parë me inspektim të dështuar refuzohet. Vendimi dhe historia e tentativës së mëparshme ruhen. | PASS |
| EQ-MNT-15 — Authoritative return-to-service determination. | `POST /assets/{assetId}/return-to-service` → `restore_service`. | `equipment.service.restore` për administratorin e kontekstit, aktor i veçantë nga inspektori, provë aktuale dhe detyrime të përmbushura. | Pas vendimit dhe mbylljes së autorizuar, aseti rikthehet në SERVICEABLE. [H](../../backend/test/database/equipment-management.db-spec.ts#L977) | Inspektimi i vjetër dhe rikthimi para mbylljes ose me mbajtje aktive refuzohen. Kualifikimi mbetet veçmas nga vlerësimi fizik. | PASS |
| EQ-MNT-16 — Preventive maintenance scheduling and duplicate-safe occurrence generation. | `POST /assets/{assetId}/preventive-schedule`, `POST …/occurrences` dhe leximet → `configure_schedule`, `generate_due`, `read_management_preventive`. | `maintenance.schedule.manage`, departamenti aktual dhe revizioni i orarit. Data interpretohet në zonën IANA të revizionit. | Dy thirrje gjenerojnë vetëm një kërkesë periodike. Orari lexohet me zonën e spitalit dhe historikun e revizioneve. [G](../../backend/test/database/equipment-management.db-spec.ts#L1209) | Data jashtë hapit, revizioni i vjetër, orari joaktiv dhe roli i huaj refuzohen. Gjenerimi aktivizohet nga kërkesa e autorizuar. | PASS |
| EQ-MNT-17 — Authorized equipment, reservation and maintenance history. | Historiku `/assets/{assetId}/history`, `/reservations` dhe `/maintenance/{requestId}/history` → projeksionet `read_management_*`. | `equipment.asset.read` për rezervimet, `maintenance.history.read` për evidencën. Scope verifikohet edhe për kërkesat historike të mirëmbajtjes. | Kthehen rreshta të autorizuar për mbajtje, defektet, inspektimet, punën dhe vendimet. [B](../../backend/test/database/equipment-management.db-spec.ts#L582) [F](../../backend/test/database/equipment-management.db-spec.ts#L977) | Kursori i subjektit tjetër dhe historia e departamentit të palidhur refuzohen. Fushat personale përjashtohen. [I](../../backend/test/database/equipment-management.db-spec.ts#L1420) | PASS |
| EQ-MNT-18 — Contextual authorization, privacy and hospital isolation. | Metodat e Equipment përdorin guard-et e projektit dhe `ContextualOperationService`. SQL aplikon `can_read`, `actor`, `assigned_actor` sipas rastit. | Profil, anëtarësi, staf, rol dhe kontekst i burimit. Vetëm runtime ka `EXECUTE` te shtatë projeksionet. | Leximi i autorizuar dhe katalogu i kufizuar u provuan. [Migrimi dhe ACL](../../backend/test/database/equipment-management.db-spec.ts#L324) | Spitali i huaj, caktimi i revokuar, anëtarësia e pezulluar dhe leximi direkt i tabelave refuzohen. [I](../../backend/test/database/equipment-management.db-spec.ts#L1420) | PASS |
| EQ-MNT-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity. | Workflow, Equipment dhe Transport zotërojnë shkrimin native. API përçon versionet dhe çelësat në `mutate(request, 'none', ...)`. | Riverifikim transaksional i lejes, spitalit dhe burimit. Riprovimi i autorizuar përdor të njëjtin çelës native. | Konkurrenca, riprova dhe shkrimet atomike verifikohen me përgjigje reale. [B](../../backend/test/database/equipment-management.db-spec.ts#L582) [C](../../backend/test/database/equipment-management.db-spec.ts#L675) [I · rollback](../../backend/test/database/equipment-management.db-spec.ts#L1541) | Konflikti i versionit dhe ai idempotent refuzohen. Një rezultat i pakonfirmuar kthehet nga shërbimi transaksional. Kufijtë Care dhe Emergency mbulohen nga regresioni. | PASS |
| EQ-MNT-20 — Production API, OpenAPI, complete regression and P14.03 handoff. | OpenAPI, regjistri i migrimeve, manifesti i katalogut, artefakti production dhe ky dorëzim Laboratory. | Runtime i kufizuar, role sintetike, instanca PostgreSQL 18 në loopback dhe kontrata HTTP të verifikuara. | 39 operacione ekzekutohen kundrejt OpenAPI. Inventarët, testet dhe historiku i plotë përputhen. [J](../../backend/test/database/equipment-management.db-spec.ts#L1612) | Readiness sinjalizon databazën e ndalur. Handoff mbulon kufijtë e pajisjeve për P14.03. Vlerësimi fizik mbetet jashtë provave sintetike. | PASS |

## Validimi përfundimtar

Testet krahasohen sipas skedarit, rrugës së suitës dhe titullit. Çdo identitet paraprak u gjet në rezultatet përfundimtare.

| Inventari | Para P14.02 | Pas P14.02 |
| --- | ---: | ---: |
| Teste unitare të kaluara | 290 | 291 |
| Teste HTTP E2E të kaluara | 258 | 258 |
| Teste integrimi PostgreSQL të kaluara | 770 | 781 |
| Totali i testeve të kaluara | 1,318 | 1,330 |
| Teste të dështuara / të anashkaluara | 0 / 0 | 0 / 0 |
| Operacione HTTP / rrugë OpenAPI | 313 / 273 | 352 / 306 |
| Migrime | 36 | 37 |
| Skema të domenit | 17 | 17 |
| Tabela me RLS / politika RLS | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 638 / 3,174 / 856 | 638 / 3,174 / 856 |
| Role IAM / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / identity-sync / worker | 519 / 5 / 9 | 526 / 5 / 9 |
| Lidhje transaksionale HTTP–SQL | 254 | 293 |
| Gjetje npm, të gjitha / runtime | 0 / 0 | 0 / 0 |

Kontratat e 313 operacioneve paraprake, bashkë me përbërësit OpenAPI, përputhen strukturë për strukturë. Migrimet 1–36 ruajnë SHA-256 dhe bajtët e blob-eve të checkpoint-it `ea0aa30c6617146b0147b90ad844130cd399ea6e`. Migrimi 36 ruan `5a01345db97ed40e00c81c127316a7404a4f2e2057d8dcee4a80bd669954317f`. Atributi `-text` verifikohet për të 37 migrimet. Në PostgreSQL 18, krahasimi live i tetë strukturave të katalogut konfirmoi vazhdimësinë e kufizimeve, RLS dhe indekseve. Signaturat, pronarët dhe ACL-të e 533 rutinave të ekspozuara paraprake përputhen.

Artefakti i prodhimit ka 132 pako runtime dhe 1,260 skedarë të kompiluar që përputhen bajt për bajt me `backend/dist`. SHA-256 i inventarit të skedarëve është `566ee301d82837903d103bedb622be529fd030893a8ed592c162fc6239d98767`. Testet A–J përdorin `dist/main.js` të atij artefakti me `NODE_ENV=production`, ofruesin sintetik HTTPS dhe principalin e kufizuar. `GET /health` dhe `GET /health/ready` dhanë 200 me databazën aktive. Pas ndalimit të databazës vetëm readiness dha 503. Rrugët e provës, Swagger dhe dokumenti OpenAPI publik dhanë 404. Testet A–J përfshijnë verifikimin e përgjigjes së suksesshme të secilit prej 39 operacioneve. Regresionet për [Transport dhe destinacionin](../../backend/test/database/transport-destination.db-spec.ts#L502), [Care dhe Emergency](../../backend/test/database/transport-destination.db-spec.ts#L571) dhe [INT-01](../../backend/test/database/shared-contract-integration.db-spec.ts#L258) mbulojnë ruajtjen e kufijve ndërmjet domeneve.

### Komandat e gate-it

Komandat backend u ekzekutuan nga `backend`. `%REPORTS%` dhe `%INT01_REPORTS%` tregojnë drejtoritë e raporteve P14.02 dhe INT-01. `%ARTIFACT%`, `%NPM_CACHE%` dhe `%STAGE_CONFIG%` tregojnë artefaktin, cache-in npm dhe konfigurimin lokal të bazës me 36 migrime. Për PostgreSQL, `POSTGRES_BIN` tregonte PostgreSQL 18 dhe `HOSPITALFLOW_P1402_RUNTIME_ARTIFACT` tregonte artefaktin final. `npm ci` u ekzekutua nga direktoria e artefaktit, TypeScript mobile nga `mobile` dhe komandat Git nga rrënja e projektit.

| Komanda | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | NestJS build dhe `npm run prisma:generate` nga prebuild, Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Lint me tipe për burimin dhe testet. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 0 | TypeScript backend. |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | TypeScript mobile. |
| `npm.cmd run prisma:validate` | 0 | Schema Prisma e vlefshme. |
| `node scripts/openapi.mjs generate` | 0 | Dokumenti OpenAPI 3.1.2. |
| `node scripts/openapi.mjs validate` | 0 | Struktura, skemat dhe referencat lokale të vlefshme. |
| `node scripts/openapi.mjs check` | 0 | Përputhje me NestJS, DTO dhe autorizimin. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | 340 kode, katalogu paraprak ruhet. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | 293 lidhje të vlefshme, 39 të reja. |
| `npm.cmd run prepare:runtime -- %ARTIFACT%` | 0 | Përgatiti paketën e ekzekutueshme të izoluar. |
| `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache %NPM_CACHE%` | 0 | Instalimi i 132 pakove të artefaktit. |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 2 --reporter json --outputFile %REPORTS%/unit-final.json` | 0 | 291 teste në 31 skedarë. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter json --outputFile %REPORTS%/http-final.json` | 0 | 258 teste në 23 skedarë. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 5 --reporter dot --reporter json --outputFile %REPORTS%/postgres-final.json` | 0 | 781 teste në 42 skedarë. |
| `node node_modules/prisma/build/index.js migrate deploy --config %STAGE_CONFIG%` | 0 | Instalimi i pastër i bazës 36 në instancë sintetike. |
| `node node_modules/prisma/build/index.js migrate deploy` | 0 | Instalimi nga zero deri në 37, përmirësimi 36 → 37 dhe përsëritja pa ndryshime. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Përputhja e skemës së instancës së migruar me Prisma. |
| `npm.cmd audit --json --registry https://registry.npmjs.org` | 0 | 0 gjetje. |
| `npm.cmd audit --omit=dev --json --registry https://registry.npmjs.org` | 0 | 0 gjetje runtime. |
| `node %REPORTS%/p1402-catalog-compare.mjs %REPORTS%/catalog-compare.json` | 0 | Evidenca e krahasimit live, përmirësimit, përsëritjes dhe diff-it. |
| `node %REPORTS%/verify-p1402.mjs %REPORTS% %INT01_REPORTS% %ARTIFACT% final` | 0 | Përputhja e identiteteve të testeve, kontratave, artefaktit dhe bajtëve historikë. |
| `node %REPORTS%/p1402-doc-check.mjs` | 0 | 20 kritere EQ, 13 kërkesa MT dhe 39 kontrata HTTP të dokumentuara. |
| `git --no-optional-locks diff --check` | 0 | Kontrolli i whitespace për ndryshimet e gjurmuara. Git raportoi njoftimet e normalizimit CRLF/LF. |
| `git fsck --full --strict --no-dangling` | 0 | Integriteti Git. |
| `git --no-optional-locks status --short --branch --untracked-files=all` | 0 | Inventari i degës, ndryshimeve dhe skedarëve të rinj. |

### Dështimet e vërejtura dhe korrigjimet

- Me principalin e kufizuar të bazës 36, tekniku i pranuar merrte `42501` për inspektimin e slotit që administratori kishte planifikuar. U ruajt identiteti i planifikuesit dhe u përdor caktimi i pranuar me slot aktiv si autoritet i inspektimit. Prova mban refuzimin për teknikun e pacaktuar.
- Build-i i parë doli me kod 1 për importin `RequireAnyPermissions`. U përdor dekoratori ekzistues `RequireAnyPermission`. Lint-i i parë kërkoi krahasuesin numerik për kodet HTTP. Kontrolli i lidhjeve fillimisht doli me kod 1 për argumentin e revizionit të checklistës. Kontrolli vërteton edhe argumentin autoritativ të revizionit.
- Ekzekutimi i parë i synuar pati 8 kalime dhe 3 dështime, kod 1. Dy prova përdorën `CORRECTIVE` pa defekt dhe morën konfliktin real nga baza. Prova e inventarit regjistroi 37 prej 39 operacioneve. DTO-ja dhe fixtures u harmonizuan me kontratën native dhe riprova ekzekutoi 39 operacione me 11 prova të kaluara, kod 0. Gate-i përfundimtar ripërsëriti skenarët së bashku me të gjithë regresionin.
- Adapteri përfundimtar përcakton ekzekutimin pa riprovim automatik. Testi unitar mbulon përçimin e `TRANSACTION_OUTCOME_UNKNOWN` dhe integrimi provon rikthimin e kryer me dështim të vonë. Nëse klienti merr rezultat të paqartë, duhet të ndjekë protokollin ekzistues të idempotencës me të njëjtin çelës.

## Skedarët e paketës

P14.02 përfshin 11 skedarë të rinj dhe 48 të përditësuar. Emrat e skedarëve të testit më poshtë shkurtohen duke përdorur prapashtesën e përbashkët të treguar.

| Ndryshimi | Skedarët |
| --- | --- |
| Burimi i ri në `backend/src/modules/equipment-management` | `equipment-management.module.ts`, `equipment-contracts.ts`, `equipment-commands.service.ts`, `equipment-commands.service.spec.ts`, `equipment-reads.service.ts`, `equipment-asset-commands.controller.ts`, `equipment-maintenance-commands.controller.ts`, `equipment-reads.controller.ts` |
| Migrimi dhe prova e re PostgreSQL | `backend/prisma/migrations/20261207100000_integrate_equipment_maintenance_management_contracts/migration.sql`, `backend/test/database/equipment-management.db-spec.ts` |
| Integrimi i modulit, verifikuesi dhe ndihmësit | `backend/src/app.module.ts`, `backend/scripts/inspect-transaction-bindings.mjs`, `backend/test/database/postgres-fixture.ts`, `backend/test/support/compiled-api-runtime.ts` |
| Testet e inventarit në `backend/test` (`.e2e-spec.ts`) | `ambulance-management`, `ambulance-transport`, `appointment-management`, `cleaning-management`, `doctor-management`, `internal-transport`, `nursing`, `openapi`, `patient-management` |
| Testet e inventarit në `backend/test/database` (`.db-spec.ts`) | `ambulance-management`, `ambulance-transport`, `ambulance`, `appointment-management`, `appointment`, `authorization`, `care`, `cleaning-management`, `communication`, `coordination`, `database-integration`, `doctor-management`, `emergency-dispatch`, `emergency-handover`, `emergency-team`, `equipment`, `hospital`, `identity-sync`, `laboratory`, `nursing`, `nutrition`, `patient-management`, `pharmacy`, `radiology`, `shared-contract-integration`, `transport-destination`, `workflow` |
| Dokumentacioni dhe kontratat e gjeneruara | Ky dokument, `AGENTS.md`, `backend/prisma/migrations/README.md`, `overview.md`, `equipment-and-maintenance.md`, `backend-database-contracts.md`, `database-integration.md`, `database-operation-manifest.json`, `openapi.json` |

## Kufizimet dhe gjendja e punës

Gjenerimi periodik i kërkesës është veprim i autorizuar. U testuan vetëm të dhëna sintetike dhe pajisje të modeluara. Vlefshmëria e pajisjeve fizike, certifikimi, pranimi institucional, përputhshmëria rregullatore dhe përdorimi klinik kërkojnë evidencë të veçantë. P14.03 merr kontratat e pajisjeve dhe të rezervimit nga ky dokument.

`feature/hospitalflow-one-architecture` mbetet te checkpoint-i i autorizuar `ea0aa30c6617146b0147b90ad844130cd399ea6e`, me prind `c55a95b3afc0c4579aa1a655d743c0b6d9aba867`. Gjendja lokale është `ahead 1` ndaj referencës lokale origin, me ndryshimet e P14.02 në working tree dhe pa skedarë të futur në staging. SHA-256 i `mobile/src/app/index.tsx` dhe i `mobile/src/services/api/client.ts` përputhen me gjendjen fillestare lokale. Publikimi GitHub mbetet `PENDING_NETWORK`.
