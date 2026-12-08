# P14.01 — API-ja e transportit të brendshëm të pacientit

## Katalogu inxhinierik i pranimit

- TR-API-01 — Production Internal Patient Transport module.
- TR-API-02 — Authorized transport request creation and retrieval.
- TR-API-03 — Current patient, encounter and location integrity.
- TR-API-04 — Authorized destination and resource availability.
- TR-API-05 — Exclusive destination reservation integrity.
- TR-API-06 — Authorized transport staff and assignment management.
- TR-API-07 — Assignment acceptance and responsibility integrity.
- TR-API-08 — Authorized patient pickup.
- TR-API-09 — Physical movement and concurrent transport protection.
- TR-API-10 — Authorized destination arrival.
- TR-API-11 — Authorized receiving handover.
- TR-API-12 — Temporary transport and original placement preservation.
- TR-API-13 — Authorized return transport.
- TR-API-14 — Atomic permanent Care location transfer.
- TR-API-15 — Cancellation, escalation and completion safeguards.
- TR-API-16 — Authorized transport history and pagination.
- TR-API-17 — Care, Emergency, Hygiene and resource boundary integrity.
- TR-API-18 — Contextual authorization, privacy and hospital isolation.
- TR-API-19 — Transactional, idempotency, concurrency, rollback and audit integrity.
- TR-API-20 — Production API, OpenAPI, complete regression and P14.02 handoff.

## Kërkesat burimore

Formulimet TR-01–TR-12 vijnë nga kërkesa e P02.10.02. [Kontrata e themelit](internal-patient-transport.md)

- TR-01 — Create Patient Transport Request.
- TR-02 — Specify Pickup Location.
- TR-03 — Specify Destination.
- TR-04 — Specify Required Transport Equipment.
- TR-05 — Assign Transport Staff.
- TR-06 — Accept Transport Task.
- TR-07 — Confirm Patient Pickup.
- TR-08 — Start Internal Transport.
- TR-09 — Confirm Destination Arrival.
- TR-10 — Confirm Receiving Staff Handover.
- TR-11 — Cancel or Reschedule Transport.
- TR-12 — Review Transport History.


## Kontrata HTTP dhe operacionet PostgreSQL

Prefiksi është `/api/v1/hospitals/internal-transport`. Të gjitha operacionet kërkojnë token të vlefshëm, `X-Hospital-Id` dhe anëtarësi aktive. Tabela përdor emrat e rutinave nga skema `hospitalflow_transport`. Kolona e fundit jep lejet efektive të kërkuara në HTTP dhe të rikontrolluara në transaksion. Rutinat native zbatojnë gjithashtu rolin specifik dhe marrëdhëniet e rastit. [Lejet](backend-database-contracts.md#p1401--transporti-i-brendshëm) · [OpenAPI 3.1.2](openapi.json)

| HTTP | OpenAPI operationId | SQL | Lejet |
| --- | --- | --- | --- |
| GET `/requests` | `listInternalTransportRequests` | `list_transport_requests` | `transport.request.read` |
| GET `/requests/{requestId}` | `getInternalTransportRequest` | `read_transport_request` | `transport.request.read` |
| GET `/requests/{requestId}/destination` | `getInternalTransportDestination` | `read_transport_destination` | `transport.request.read` |
| GET `/requests/{requestId}/destination/reservation` | `getInternalTransportDestinationReservation` | `read_destination_reservation` | `transport.request.read` |
| GET `/requests/{requestId}/workers` | `listInternalTransportWorkers` | `list_transport_workers` | `transport.task.assign` |
| GET `/equipment` | `listInternalTransportEquipment` | `list_transport_equipment` | `transport.equipment.read` |
| GET `/modes` | `listInternalTransportModes` | `mode_catalog` | `transport.mode.manage` ose `transport.request.read` |
| GET `/requests/{requestId}/history` | `listInternalTransportEvents` | `list_transport_events` | `transport.history.read` |
| GET `/requests/{requestId}/plans` | `listInternalTransportPlans` | `list_transport_plans` | `transport.history.read` |
| GET `/requests/{requestId}/assignments` | `listInternalTransportAssignments` | `list_transport_assignments` | `transport.history.read` |
| POST `/requests` | `createInternalTransportRequest` | `create_request` | `transport.request.create` |
| POST `/requests/{requestId}/reschedule` | `rescheduleInternalTransport` | `reschedule` | `transport.request.reschedule` |
| POST `/requests/{requestId}/return` | `createInternalTransportReturn` | `create_return` | `transport.return.create` |
| POST `/requests/{requestId}/assignments` | `assignInternalTransportWorker` | `assign_task` | `transport.task.assign` |
| POST `/requests/{requestId}/assignments/{assignmentId}/response` | `respondToInternalTransportAssignment` | `respond_assignment` | `transport.task.accept` |
| POST `/requests/{requestId}/equipment-reservations` | `reserveInternalTransportEquipment` | `reserve_equipment` | `transport.equipment.reserve` |
| POST `/requests/{requestId}/equipment-releases` | `releaseInternalTransportEquipment` | `release_equipment` | `transport.equipment.reserve` |
| POST `/requests/{requestId}/destination/evaluations` | `evaluateInternalTransportDestination` | `evaluate_destination` | `transport.readiness.evaluate` |
| POST `/requests/{requestId}/destination/reservation` | `reserveInternalTransportDestination` | `reserve_destination` | `transport.request.reschedule` |
| POST `/requests/{requestId}/pickup` | `confirmInternalTransportPickup` | `confirm_pickup` | `transport.patient.pickup` |
| POST `/requests/{requestId}/start` | `startInternalTransportMovement` | `start_transport` | `transport.task.execute` |
| POST `/requests/{requestId}/arrival` | `confirmInternalTransportArrival` | `confirm_arrival` | `transport.destination.arrive` |
| POST `/requests/{requestId}/handover/submission` | `submitInternalTransportHandover` | `submit_handover` | `transport.handover.submit` |
| POST `/requests/{requestId}/handover/confirmation` | `confirmInternalTransportHandover` | `confirm_handover` | `transport.handover.confirm` |
| POST `/requests/{requestId}/care-transfer` | `applyInternalTransportCareLocationTransfer` | `apply_transfer` | `transport.care.transfer` |
| POST `/requests/{requestId}/complete` | `completeInternalTransportRequest` | `finish_transport` | `transport.task.complete` |
| POST `/requests/{requestId}/cancel` | `cancelInternalTransportRequest` | `finish_transport` | `transport.request.cancel` |
| POST `/requests/{requestId}/escalations` | `escalateInternalTransportRequest` | `escalate` | `transport.escalation.manage` ose `transport.escalation.report` |
| POST `/requests/{requestId}/escalations/{escalationId}/resolution` | `resolveInternalTransportEscalation` | `resolve_escalation` | `transport.escalation.manage` |

`POST /requests` dhe `POST /requests/{requestId}/return` kthejnë 201 dhe `Location` drejt detajit. Komandat e tjera kthejnë 200 dhe `{data: {id}, meta: {requestId}}`. `id` është ID-ja native e rezultatit, për shembull e rishikimit të situatës, caktimit, rezervimit, hapit ose vendndodhjes së Care. Merret gjendja e re me `GET /requests/{requestId}`. Çdo komandë kërkon `Idempotency-Key` UUID dhe të gjitha komandat mbi një kërkesë përdorin `version` të kërkesës, përfshirë përgjigjen ndaj një caktimi. Krijimi fillestar kontrollon `expectedLocationId`. Validimi HTTP kontrollon formën, fushat e lejuara, UUID-të dhe kohën me zonë. PostgreSQL kontrollon lidhjet, fazën dhe integritetin. `requestedAt` ruhet dhe serializohet në UTC. Prioriteti lexohet nga Workflow, me vlerën native fillestare `NORMAL`. [Validimi i kërkesave](api-architecture-validation.md) · [OpenAPI](openapi.json)

## Autoriteti dhe përgjegjësia e transportit

- Një mjek, infermier ose kryeinfermier me rol dhe leje në departamentin e marrjes dhe caktim aktiv në ekipin e Care hap kërkesën për pacientin, episodin dhe vendndodhjen që përputhen. Rishikimet e planit mbeten në historik. Koordinatori i departamentit të marrjes cakton ose zëvendëson personelin e pranueshëm para marrjes së pacientit. Punonjësi i ofertës vendos për pranimin ose refuzimin e vet.
- Marrja konfirmohet nga profesionisti i autorizuar i Care, me planin aktual, pacientin e duhur, afatin e planit, caktimin e pranuar dhe kushtet aktuale të destinacionit e pajisjes. Punonjësi i caktuar nis lëvizjen dhe regjistron mbërritjen në dhomën e planit. Mbërritja dhe nominimi i marrësit prodhojnë hapa të veçantë. Marrësi i nominuar dhe me rol, leje dhe departament të vlefshëm konfirmon dorëzimin e duhur.
- Dalja e përkohshme dhe kthimi ndajnë `journey_id`. Shtrati dhe vendndodhja Care mbeten aktive gjatë të dyja këmbëve. Përfundimi i daljes hap mundësinë e kthimit dhe e ruan përgjegjësinë fizike. Vetëm marrësi që e konfirmoi daljen mund të krijojë kthimin dhe të konfirmojë marrjen e pacientit në pikën e kthimit. Leximi i planit të kthimit nga ky marrës kufizohet te faza `REQUESTED` dhe kërkon kompetencën aktuale të marrjes. Historiku vazhdon të përdorë kontekstin standard. Destinacioni i kthimit fiksohet te dhoma dhe shtrati origjinal. Përfundimi i kthimit liron përgjegjësinë. Lëvizjet nuk hapin episode klinike.
- Pas dorëzimit të konfirmuar për transferim të përhershëm, `apply_transfer` kërkon profesionist të departamentit pritës me caktim aktiv dhe `encounter.location.manage`. Një transaksion ekzekuton `hospitalflow_care.move_encounter_internal`, mbyll vendosjen e mëparshme, cakton vendosjen e re dhe ruan referencën, auditin, outbox-in dhe çelësin e rezultatit. Dorëzimi operativ ka transaksionin e vet vendas. Dështimi në konfirmim ruan `HANDOVER_PENDING`. Dështimi në transferim ruan `HANDED_OVER`, përgjegjësinë aktive dhe vendosjen origjinale. Përfundimi i autorizuar liron përgjegjësinë dhe pajisjet.
- `CANCELLED` lejohet para marrjes dhe mbyll caktimin e rezervimin përkatës. Pasi merret pacienti, raportimi i kushtit hap eskalim të strukturuar. Koordinatori e zgjidh me kontratën e Workflow. Eskalimi i hapur pengon përfundimin. Transporti dhe ambulanca ruajnë evidencën e përgjegjësisë në domenet përkatëse. [Themeli i transportit](internal-patient-transport.md) · [Kontrata e ambulancës](ambulance-transport-handover-api.md)

## Disponueshmëria dhe kufijtë ndërmjet domeneve

`GET /destination` paraqet topologjinë aktive, shtratin e zënë, rezervimin Emergency dhe versionin e politikës Hygiene për planin efektiv. `lastEvaluation` jep evidencën e fundit dhe mund t'i përkasë një politike të mëparshme. `POST /destination/evaluations` ruan rivlerësimin. Për planin e përhershëm me shtrat, `POST /destination/reservation` e rezervon në mënyrë ekskluzive. Marrja mund ta fitojë rezervimin në transaksionin që regjistron përgjegjësinë fizike. Nisja dhe transferimi kërkojnë rezervimin për planin efektiv dhe kontrollojnë sërish kushtet. [Cikli i rezervimit](#p140101--rezervimi-ekskluziv-i-shtratit) · [P10 Hygiene](cleaning-management-api.md) · [P13 gatishmëria](emergency-team-resource-readiness-api.md)

`GET /equipment` tregon `operationallyAvailable` nga `hospitalflow_equipment.eligible` dhe `reserved` nga `outstanding_reservation`. Këto dy fakte vijnë nga aseti kanonik dhe rezervimet e përbashkëta. Rezervimi autoritativ kontrollon përshtatshmërinë e modalitetit, ID-në spitalore, gjendjen e asetit dhe konfliktet, brenda transaksionit. Projekson referencën operative dhe versionin e Transport. Konfigurimi teknik, inspektimi, defektet dhe rikthimi në shërbim i përkasin Equipment. [Themeli Equipment](equipment-and-maintenance.md)

## Privatësia, faqosja dhe gabimet

`GET /requests` përdor `view=ALL|ASSIGNED`. `ALL` kufizohet te rastet që aktori mund të shohë. `ASSIGNED` kërkon caktim efektiv dhe pranueshmëri aktuale të punonjësit. `patientReference` shfaq vetëm kodin e brendshëm për punonjësin e pranuar dhe ende të pranueshëm. Përgjigjja përmban kontekst operacional të strukturuar. Emrat, kontaktet, diagnozat, ID-të e pacientit dhe episodit, shënimet klinike dhe payload-et e papërpunuara të eventeve nuk bëjnë pjesë në projeksion. Lista e personelit jep ID-në, kodin dhe një fakt për caktim të hapur.

Kursorët e nënshkruar lidhin koleksionin, spitalin, subjektin, anëtarësinë dhe filtrat. Historiku, planet dhe caktimet lidhin edhe kërkesën. Renditja është `createdAt DESC, id DESC` dhe faqja lejon deri 100 hyrje. PostgreSQL kufizon leximin e brendshëm në 101 për zbulimin e faqes pasuese. Marrëdhënia riprovohet për çdo faqe. Faqosja përshkon të dhënat që aktori sheh në atë çast. Ndryshimet e gjendjes ose të autorizimit mes faqeve mund të ndryshojnë rezultatet.

HTTP kthen `403` për mungesë të kontekstit ose lejes dhe `404` për një rast jashtë kontekstit të lejuar. Konflikti i versionit ose vendosjes së njohur, përplasja e idempotencës dhe konflikti i gjendjes kanë kode të dallueshme `409`. Konflikti i transaksionit dhe rezultati i panjohur ruhen si kontrata më vete. Përsëritja e një komande me të njëjtën ngarkesë administrohet nga `hospitalflow_workflow.claim` dhe `retain_result` për spitalin, aktorin dhe operacionin. Leja rikontrollohet para ripërdorimit. Backend-i nuk përsërit automatikisht komandat Transport. [Kontratat transaksionale](backend-database-contracts.md) · [OpenAPI](openapi.json)

## Handoff për P14.02 Equipment and Maintenance

`equipmentId` në Transport përputhet me ID-në e asetit kanonik. `equipmentKind` tregon nevojën e modalitetit. `operationallyAvailable` dhe `reserved` kanë kuptime të veçanta. Skenari F ushtron rezervimin ekzistues `OPERATIONS`, përplasjen mes dy transporteve, lirimin para marrjes dhe mbrojtjen deri në përfundim. P14.02 duhet të përdorë të njëjtën gjendje të asetit, inspektimet dhe rezervimet e përbashkëta, përfshirë kufizimet për pajisjet e zëna. API-ja P14.01 ka mbulim operacional dhe verifikim me të dhëna sintetike. Përdorimi fizik dhe pranimi klinik kërkojnë verifikime të tjera. [Manifesti PostgreSQL](database-operation-manifest.json) · [Themeli Equipment](equipment-and-maintenance.md)


## Gjurmueshmëria e kërkesave burimore

| ID | Implementimi i kërkesës burimore | Prova |
| --- | --- | --- |
| TR-01 | `POST /requests` → `create_request`. Care autorizon krijuesin për episodin aktiv. | A, H |
| TR-02 | `expectedLocationId` fikson vendosjen aktuale. `create_request` merr dhomën e marrjes nga Care dhe Organization. | A, G, H |
| TR-03 | `destinationRoomId` dhe `destinationBedId` kontrollohen nga kontrata native. `GET /destination` dhe `POST /destination/evaluations` japin faktet. `POST …/destination/reservation` siguron ekskluzivitet për shtratin e planit të përhershëm. | P14.01 A, B, C, G dhe P14.01.01 A, B, C, D |
| TR-04 | `modeId` cakton llojin e pajisjes së kërkuar. `reserve_equipment` e lidh me aset ekzistues. | A, F |
| TR-05 | `POST /requests/{requestId}/assignments` → `assign_task` me kontrollin e departamentit dhe pranueshmërisë. | A, H |
| TR-06 | `POST /requests/{requestId}/assignments/{assignmentId}/response` → `respond_assignment` për ofertën personale. | A, H |
| TR-07 | `POST /requests/{requestId}/pickup` → `confirm_pickup` me versionin dhe planin efektiv. Marrja për një transferim të përhershëm me shtrat kontrollon ose krijon rezervimin përpara regjistrimit të përgjegjësisë. | P14.01 A, D, F, G dhe P14.01.01 A, E, F, H |
| TR-08 | `POST /requests/{requestId}/start` → `start_transport` për punonjësin aktiv pas marrjes. Nisja konfirmon sërish rezervimin dhe pranueshmërinë e shtratit kur zbatohen. | P14.01 A, G dhe P14.01.01 E, F, I |
| TR-09 | `POST /requests/{requestId}/arrival` → `confirm_arrival` për planin dhe dhomën aktuale. | A, B, regresioni Transport |
| TR-10 | `POST .../handover/submission` dhe `POST .../handover/confirmation` ruajnë dorëzimin dhe pranimin e atribuuar. `apply_transfer` konsumon rezervimin e planit gjatë ndryshimit atomik të vendosjes Care. | P14.01 A, B, E dhe P14.01.01 F, G |
| TR-11 | `reschedule` ruan revizionin dhe e ndërron rezervimin në mënyrë atomike. `finish_transport` anulon para marrjes dhe liron rezervimin e rastit. | P14.01 A, F dhe P14.01.01 D, E |
| TR-12 | `GET …/history`, `GET …/plans` dhe `GET …/assignments` japin historikun e autorizuar. Historiku përfshin marrjen, zëvendësimin, anulimin dhe konsumimin e rezervimit. | P14.01 A, H dhe P14.01.01 D, E, F, G |

## Matrica TR-API-01 deri TR-API-20

A–H janë rastet emërtuara në [provat HTTP me PostgreSQL dhe identitet sintetik](../../backend/test/database/internal-transport.db-spec.ts). Provat shtesë gjenden te [kontratat HTTP](../../backend/test/internal-transport.e2e-spec.ts), [validimi i hyrjeve](../../backend/src/modules/internal-transport/internal-transport-contracts.spec.ts), [boshllëqet në P13](../../backend/test/database/transport-api-baseline.db-spec.ts) dhe [regresioni SQL](../../backend/test/database/transport.db-spec.ts). Emrat e rutinave në matricë shërbejnë si referencë implementimi në [hartën HTTP–SQL](#kontrata-http-dhe-operacionet-postgresql). Rrugët me `…` fillojnë me `/requests/{requestId}`.

| Kriteri | HTTP, SQL dhe lejet efektive | Konteksti dhe garancia vendase | Evidenca pozitive | Evidenca negative dhe kufizimi | Rivlerësimi P14.01.01 | Gjendja |
| --- | --- | --- | --- | --- | --- | --- |
| TR-API-01 | `InternalTransportModule`, 10 GET dhe 19 POST. Lejet dhe SQL sipas hartës së operacioneve. | Module, controllers dhe shërbime të injektuara në `AppModule`. Kontekst i besuar dhe Zod në hyrje. | 29 operacione të dokumentuara dhe të ushtruara me artefaktin e kompiluar. | E2E mohon hyrjen pa leje dhe ngarkesat e pavlefshme. | Dy kontratat e rezervimit në artefakt dhe regjistrimi i të 29 operacioneve Transport në OpenAPI. | PASS |
| TR-API-02 | `POST /requests` / `create_request` me `transport.request.create`. `GET /requests` dhe `GET …` / `list_transport_requests` dhe `read_transport_request` me `transport.request.read`. | Profesionist i Care me marrëdhënie të vlefshme. Detaji dhe lista kontrollojnë aktorin, spitalin dhe rastin. | A dhe H krijojnë dhe lexojnë gjendjen dhe identitetin e rezultatit. | H mohon pacientin e gabuar, infermierin e palidhur dhe spitalin tjetër. | A dhe H verifikojnë kontekstin e kërkesës dhe leximin e rezervimit nga rolet përkatëse. | PASS |
| TR-API-03 | `POST /requests`, `POST …/pickup`, `POST …/care-transfer`. `create_request`, `confirm_pickup` dhe `apply_transfer`. Lejet përkatëse dhe `encounter.read.assigned` ose `encounter.location.manage`. | Marrëdhënia pacient–episod–vendosje aktuale kontrollohet nga Care dhe transaksioni native. | A ruan vendosjen origjinale. B transferon vetëm pacientin dhe episodin e planit. | H mohon përzierjen e identifikuesve. A mohon planin e vjetër. | B dhe G ruajnë marrëdhënien me episodin dhe vendosjen origjinale. H refuzon planin tjetër. | PASS |
| TR-API-04 | `GET …/destination`, `GET /modes`, `GET /equipment` dhe `POST …/destination/evaluations`. `read_transport_destination`, `mode_catalog`, `list_transport_equipment` dhe `evaluate_destination`. Lejet e leximit dhe `transport.readiness.evaluate`. | Infrastruktura aktuale, okupimi dhe evidenca autoritative të ndara. Koordinatori regjistron rivlerësimin. | A, B, F dhe G lexojnë katalogun, pajisjen, burimet dhe evidencën Hygiene. | F dhe G bllokojnë aset të zënë, shtrat të zënë, rezervim Emergency dhe evidencë Hygiene të vjetër. | C dhe H provojnë rezervimin Emergency dhe shtratin joaktiv. Regresioni kontrollon Hygiene dhe Equipment. | PASS |
| TR-API-05 | `POST …/destination/reservation` → `reserve_destination` me `transport.request.reschedule`. `GET …/destination/reservation` → `read_destination_reservation` me `transport.request.read`. `apply_transfer` përdor lejet ekzistuese të Transport dhe Care. | Rezervimi i planit, ekskluziviteti i shtratit dhe kyçja e përbashkët me Care dhe Emergency. Marrja dhe nisja kërkojnë rezervimin kur zbatohet. | A, B, C dhe F provojnë ekskluzivitetin para marrjes dhe konsumimin atomik. | D, E, G dhe H provojnë mbrojtjen e rezervimit, refuzimin e konfliktit dhe rikthimin e plotë. Rastet historike të papajtueshme kërkojnë rakordim para migrimit. | A–G provojnë marrjen ekskluzive para pickup-it, zëvendësimin, anulimin, konsumimin dhe rollback-un. | PASS |
| TR-API-06 | `GET …/workers` dhe `POST …/assignments` me `transport.task.assign`. `list_transport_workers` dhe `assign_task`. | Koordinator aktiv i departamentit të marrjes. Punonjësi duhet të ketë rol, leje dhe afilim të vlefshëm. | A liston dhe cakton. H zëvendëson dhe ruan historikun. | A mohon drejtorinë për koordinatorin e departamentit tjetër. H refuzon versionin e vjetër. | H verifikon caktimin e zëvendësuar. Drejtoria dhe afilimi mbulohen nga suitat Transport. | PASS |
| TR-API-07 | `GET /requests?view=ASSIGNED` dhe `POST …/assignments/{assignmentId}/response`. `list_transport_requests` dhe `respond_assignment` me `transport.request.read` dhe `transport.task.accept`. | Caktimi personal ruan historikun dhe kërkon kontekst aktual. Kodi i pacientit i kufizohet ofertës së pranuar dhe personelit ende të pranueshëm. | A dhe H pranojnë ose refuzojnë ofertën dhe verifikojnë radhën. | H heq qasjen dhe replay-n pas zëvendësimit. | A dhe H verifikojnë statusin e ofertës dhe kufirin e leximit pas revokimit. | PASS |
| TR-API-08 | `POST …/pickup` → `confirm_pickup` me `transport.patient.pickup`. | Profesionisti i Care në marrje ose marrësi i legjitimuar i këmbës së kthimit. Kontroll i planit, kohës, pajisjes, caktimit dhe destinacionit. | A, D dhe G regjistrojnë marrjen dhe përgjegjësinë. | A mohon punonjësin dhe planin e vjetër. F dhe G mohojnë kushtet e paplotësuara. | A refuzon pickup-in e humbësit. E dhe F kontrollojnë marrjen me rezervim eksplicit ose atomik. | PASS |
| TR-API-09 | `POST …/pickup` dhe `POST …/start` → `confirm_pickup`, `start_transport` me `transport.patient.pickup` dhe `transport.task.execute`. | Indeksi për një udhëtim fizik të hapur të pacientit dhe caktimi aktual. | A lëviz pas marrjes. D lejon një marrje nga dy komanda paralele. | D verifikon 409, gjendje dhe claim të paprekur për humbësin. G pengon nisjen kur vjetrohet prova. | E ruan përgjegjësinë pas pickup-it. F dhe G ruajnë kufijtë midis nisjes, mbërritjes dhe transferimit. | PASS |
| TR-API-10 | `POST …/arrival` → `confirm_arrival` me `transport.destination.arrive`. | Punonjësi efektiv, faza `IN_TRANSIT`, plani dhe dhoma përkatëse. | A dhe B regjistrojnë mbërritje para dorëzimit. | A pengon përfundimin vetëm pas mbërritjes. Regresioni SQL mbulon destinacionin e gabuar. | F dhe G kalojnë në mbërritjen e planit. Regresioni Transport refuzon dhomën e gabuar. | PASS |
| TR-API-11 | `POST …/handover/submission` dhe `POST …/handover/confirmation` → `submit_handover` dhe `confirm_handover`. `transport.handover.submit` dhe `transport.handover.confirm`. | Punonjësi efektiv nominon profesionistin e departamentit. Konfirmimi lidhet me nominimin dhe planin. | A, B dhe E ruajnë hapin e atribuuar të dorëzimit. | E mohon marrësin dhe ID-në e gabuar dhe ruan përgjegjësinë në rollback. | F dhe G regjistrojnë pranimin e nominuar para transferimit. Regresioni mohon marrësit e palidhur. | PASS |
| TR-API-12 | `POST …/pickup`, `…/complete` dhe detaji. `confirm_pickup`, `finish_transport`, `read_transport_request`. Lejet e marrjes, mbylljes dhe leximit. | Udhëtimi i përkohshëm lidhet me vendosjen e origjinës. Dalja e përfunduar ruan përgjegjësinë deri te kthimi. | A provon shtratin e pandryshuar dhe vetëm një episod. | A pengon mbylljen para dorëzimit dhe devijimin e kthimit. | I ruan të njëjtën vendosje dhe të njëjtin shtrat në dalje e kthim. | PASS |
| TR-API-13 | `POST …/return` → `create_return` me `transport.return.create`. `GET …` → `read_transport_request` me `transport.request.read`. | Vetëm marrësi që konfirmoi daljen. Leximi i kthimit për marrje kërkon rol, departament, leje dhe fazë aktuale. | A krijon, lexon dhe përfundon kthimin pa humbur vendosjen. | A mohon marrësin e palidhur, historikun pa marrëdhënie dhe leximin e kufizuar pas marrjes. | I kryen kthimin me marrësin e autorizuar dhe historikun të lidhur me daljen. | PASS |
| TR-API-14 | `POST …/care-transfer` → `apply_transfer` / `move_encounter_internal`. `transport.care.transfer` dhe `encounter.location.manage`. | Caktim Care, dorëzim i konfirmuar dhe vendosje origjinale. Gjendja, auditi, outbox-i dhe rezultati ruhen në të njëjtin transaksion. | B verifikon një alokim të ri, historikun dhe replay-n me të njëjtën ID. | B mohon para dorëzimit ose pa marrëdhënie. C dhe E verifikojnë rollback. | F konsumon rezervimin dhe krijon një vendosje. G rikthen të dyja pjesët në dështim. | PASS |
| TR-API-15 | `POST …/cancel`, `…/escalations`, `…/escalations/{escalationId}/resolution`, `…/complete`. `finish_transport`, `escalate`, `resolve_escalation`. Lejet e mbylljes dhe eskalimit sipas hartës. | Koordinatori kontrollon mbylljen. Punonjësi raporton vetëm brenda përgjegjësisë së vet. | F anulon një kërkesë të hershme dhe përfundon një rast pas zgjidhjes. | F mohon anulimin dhe lirimin në lëvizje, si dhe mbylljen me eskalim të hapur. | D dhe E verifikojnë riplanifikimin dhe anulimin me rezervim. Regresioni ruan eskalimin. | PASS |
| TR-API-16 | `GET …/history`, `GET …/plans` dhe `GET …/assignments`. `list_transport_events`, `list_transport_plans`, `list_transport_assignments` me `transport.history.read`. | Historik minimal me renditje dhe kursor të lidhur me rastin dhe aktorin. | A ruan dy revizione. H verifikon historikun e caktimit dhe vijimin e faqes. | H mohon ndërrimin e kërkesës, filtrit, spitalit, aktorit dhe koleksionit. | D–G provojnë eventet e rezervimit. Regresioni ruan faqosjen me kursor të lidhur me kontekstin. | PASS |
| TR-API-17 | `GET …/destination` dhe komandat për kushtet, marrjen, pajisjen dhe transferimin. Lejet në hartën HTTP–SQL. | Organization, Care, Emergency, Hygiene dhe Equipment vendosin faktet. Workflow ruan efektet operative. | C, F dhe G verifikojnë një alokim aktiv, rezervimin kanonik dhe Hygiene. | F dhe G provojnë pengimin e mbishkrimit të rezervimit, të okupimit dhe të provës së vjetruar. | B, C dhe H provojnë kufijtë Care, Emergency dhe Organizatë. Hygiene dhe Equipment mbulohen në regresion. | PASS |
| TR-API-18 | Të gjitha operacionet me guards, `ContextualOperationService` dhe SQL me autorizim kontekstual. | RLS, principal runtime i kufizuar, projeksione të kontrolluara dhe kontekst i rivlerësuar. | A dhe H verifikojnë shikimin e lidhur dhe kufizimin e kodit të pacientit. | H mohon spitalin, anëtarësinë e pezulluar e caktimin e revokuar. Katalogu dhe testet mohojnë qasjen direkte. | H provon mbrojtjen e qasjes dhe rikontrollin e identitetit. Katalogu verifikon RLS dhe grantet. | PASS |
| TR-API-19 | 18 POST me claim/receipt native, version të pritur dhe `mutate(..., 'none')`. | Efekte atomike dhe kode të ndryshme për versionin, idempotencën, gjendjen dhe rezultatin e panjohur. | B, C, D, E dhe H verifikojnë replay dhe fituesit e vetëm. | E injekton dështim në COMMIT për dy hapa. C, D dhe F provojnë humbësit pa claim. Rezultati i panjohur provohet nga regresioni i mekanizmit të përbashkët. | A–G provojnë versionin, konkurrencën, replay-n dhe rollback-un. Ruhet trajtimi i rezultatit të panjohur në transaksionet e përbashkëta. | PASS |
| TR-API-20 | 29 operacione Transport, 252 lidhje SQL dhe 340 leje. [Handoff Equipment](#handoff-për-p1402-equipment-and-maintenance). | Artefakt i izoluar, OpenAPI 3.1.2, regresion i plotë dhe verifikim i 34 migrimeve historike. | 1 310 teste kalojnë me kodin 0 për secilën suitë. 309 kontrata të mëparshme përputhen dhe dy operacionet e reja u provuan kundrejt OpenAPI. | Operacionet e testit dhe Swagger publik kthejnë 404. Build-i dhe qasja provohen me të dhëna sintetike. | Regresioni final me kod 0, krahasimi i kontratave, artefakti dhe handoff-i INT-01/P14.02. | PASS |


## Inventari i skedarëve lokalë

### Krijuar në P14.01

- `backend/prisma/migrations/20261206160000_integrate_internal_patient_transport_contracts/migration.sql`
- `backend/src/modules/internal-transport/internal-transport-commands.controller.ts`
- `backend/src/modules/internal-transport/internal-transport-commands.service.ts`
- `backend/src/modules/internal-transport/internal-transport-contracts.spec.ts`
- `backend/src/modules/internal-transport/internal-transport-contracts.ts`
- `backend/src/modules/internal-transport/internal-transport-reads.controller.ts`
- `backend/src/modules/internal-transport/internal-transport-reads.service.ts`
- `backend/src/modules/internal-transport/internal-transport.module.ts`
- `backend/test/database/internal-transport.db-spec.ts`
- `backend/test/database/transport-api-baseline.db-spec.ts`
- `backend/test/internal-transport.e2e-spec.ts`
- `backend/test/support/internal-transport-operations.ts`
- `docs/architecture/internal-patient-transport-api.md`

### Përditësuar në P14.01

- `AGENTS.md`
- `backend/prisma/migrations/README.md`
- `backend/scripts/inspect-transaction-bindings.mjs`
- `backend/src/app.module.ts`
- `backend/test/ambulance-management.e2e-spec.ts`
- `backend/test/ambulance-transport.e2e-spec.ts`
- `backend/test/appointment-management.e2e-spec.ts`
- `backend/test/cleaning-management.e2e-spec.ts`
- `backend/test/database/ambulance-management.db-spec.ts`
- `backend/test/database/ambulance-transport.db-spec.ts`
- `backend/test/database/ambulance.db-spec.ts`
- `backend/test/database/appointment-management.db-spec.ts`
- `backend/test/database/appointment.db-spec.ts`
- `backend/test/database/authorization.db-spec.ts`
- `backend/test/database/care.db-spec.ts`
- `backend/test/database/cleaning-management.db-spec.ts`
- `backend/test/database/communication.db-spec.ts`
- `backend/test/database/coordination.db-spec.ts`
- `backend/test/database/database-integration.db-spec.ts`
- `backend/test/database/doctor-management.db-spec.ts`
- `backend/test/database/emergency-dispatch.db-spec.ts`
- `backend/test/database/emergency-handover.db-spec.ts`
- `backend/test/database/emergency-team.db-spec.ts`
- `backend/test/database/hospital.db-spec.ts`
- `backend/test/database/identity-sync.db-spec.ts`
- `backend/test/database/laboratory.db-spec.ts`
- `backend/test/database/nursing.db-spec.ts`
- `backend/test/database/nutrition.db-spec.ts`
- `backend/test/database/patient-management.db-spec.ts`
- `backend/test/database/pharmacy.db-spec.ts`
- `backend/test/database/postgres-fixture.ts`
- `backend/test/database/radiology.db-spec.ts`
- `backend/test/database/transport.db-spec.ts`
- `backend/test/database/workflow.db-spec.ts`
- `backend/test/doctor-management.e2e-spec.ts`
- `backend/test/nursing.e2e-spec.ts`
- `backend/test/openapi.e2e-spec.ts`
- `backend/test/patient-management.e2e-spec.ts`
- `backend/test/support/compiled-api-runtime.ts`
- `docs/architecture/backend-database-contracts.md`
- `docs/architecture/database-integration.md`
- `docs/architecture/database-operation-manifest.json`
- `docs/architecture/openapi.json`
- `docs/architecture/overview.md`

Puna lokale ekzistuese në `mobile/src/app/index.tsx` dhe `mobile/src/services/api/client.ts` u verifikua me SHA-256 kundrejt gjendjes para checkpoint-it. `git diff --cached --name-only` ktheu listë bosh. Ndryshimet e testit për paketat e mëparshme përditësojnë inventarët e agreguar për paketën shtesë dhe ruajnë rastet e mëparshme.


## Evidenca historike P14.01 me 34 migrime

| Inventari | P13 | P14.01 |
| --- | ---: | ---: |
| Teste unitare | 287 | 290 |
| Teste HTTP E2E | 255 | 258 |
| Teste PostgreSQL | 739 | 751 |
| Teste gjithsej | 1 281 | 1 299 |
| Dështuar / anashkaluar | 0 / 0 | 0 / 0 |
| Operacione HTTP / shtigje OpenAPI | 282 / 245 | 309 / 270 |
| Migrime | 33 | 34 |
| Skema / tabela RLS / politika | 17 / 247 / 263 | 17 / 247 / 263 |
| Foreign keys / kufizime të tjera / indekse | 634 / 3 159 / 849 | 634 / 3 159 / 849 |
| Role / leje / delegime rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / identity-sync / notification-worker | 507 / 5 / 9 | 515 / 5 / 9 |
| Lidhje transaksionale | 223 | 250 |
| Gjetje audit npm i plotë / runtime | 0 / 0 | 0 / 0 |

Krahasimi kontrollon identitetin e 1 281 testeve të P13 me shtegun, emrin e suitës, titullin dhe shumësinë. Në inventarin PostgreSQL, nëntë rezultatet e riprovës zëvendësojnë rezultatet për të njëjtat identitete në ekzekutimin e plotë. Kodi dhe migrimi i ekzekutuar në regresion përputhen me artefaktin përfundimtar. Provat e artefaktit janë pjesë e suitës PostgreSQL. 33 migrimet historike u krahasuan me përmbajtjen e P13, indeksin dhe databazën e migruar. Vendosja nga zero, vendosja mbi P13 të populluar dhe përsëritja provohen në klasterë të izoluar. Manifesti krahason të 521 funksionet e kataloguara më parë. OpenAPI krahason objektin e operacionit për secilin prej 282 kontratave ekzistuese dhe komponentët e përbashkët. [Manifesti PostgreSQL](database-operation-manifest.json) · [OpenAPI](openapi.json)

Artefakti u përgatit te `%TEMP%/hospitalflow-p1401-final-6zr5rdl188wdv9hpv8c5or/artifact-verified`. Inventari i 1 233 skedarëve të kompiluar përputhet me `backend/dist`. SHA-256 i inventarit të skedarëve është `3269054078bbf4dab4175919fefd18a59830eae164448baecf4787f81789b011`. Prova me NestJS dhe HTTPS sintetik verifikon përgjigjet e të 27 operacioneve kundrejt OpenAPI, `GET /health` dhe `GET /health/ready` me 200, dhe rrugët testuese dhe Swagger publik me 404.

### Komandat dhe kodet e daljes

| Kontrolli | Komanda e ekzekutuar | Dalja dhe rezultati |
| --- | --- | --- |
| Build dhe gjenerim | `npm.cmd run build`, që thërret `npm run prisma:generate` nga `prebuild` | 0. Prisma Client 7.10.1 dhe build NestJS. |
| Skema Prisma | `npm.cmd run prisma:validate` | 0. |
| Tipet dhe lint | `npm.cmd run lint` dhe `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 0 për secilën. Lint pa paralajmërime në provën përfundimtare. |
| Mobile | `npx.cmd --no-install tsc --noEmit` nga `mobile/` | 0. |
| Unit | `node node_modules/vitest/vitest.mjs run --reporter=dot --reporter=json --outputFile.json=<raporti-unit>` | 0. 290 teste në 30 skedarë. |
| HTTP E2E | `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile.json=<raporti-http>` | 0. 258 teste në 23 skedarë. |
| PostgreSQL 18.0 | `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 3 --reporter=dot --reporter=json --outputFile.json=<raporti-postgres>` | 1 në ekzekutimin e plotë, me 750 kalime. 0 në riprovën e 9 testeve të `test/database/database-integration.db-spec.ts` pas rigjenerimit të manifestit. 751 identitete të verifikuara në total. |
| Migrimi | `prisma migrate deploy --config <konfigurimi-sintetik>`, `prisma migrate deploy` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda klasterëve të provës. | 0. Vendosje nga zero dhe rritje nga 33 në 34, përsëritje, restaurim dhe krahasim bosh Prisma. |
| OpenAPI | `node scripts/openapi.mjs generate`, `node scripts/openapi.mjs validate` dhe `node scripts/openapi.mjs check` | 0 për secilën. 27 operacione shtesë, 282 kontrata të krahasuara me commit-in P13. |
| Lejet dhe lidhjet SQL | `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 për të dyja. 340 leje dhe 250 lidhje. |
| Përgatitja e artefaktit | `npm.cmd run prepare:runtime -- <artefakti>` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache <cache>` në artefakt | 0 për të dyja. 132 paketa runtime. |
| Varësitë | `npm.cmd audit --registry=https://registry.npmjs.org --json` dhe `npm.cmd audit --omit=dev --registry=https://registry.npmjs.org --json` | 0 për të dyja dhe zero gjetje. |
| Krahasimi i provave | `node verify-p1401.mjs <provat-P1401> <provat-P1302> <artefakti> final` | 0. 1 281 identitete të P13 dhe 18 të reja, pa numërim të dyfishtë. |
| Git | `git diff --check`, `git -c core.preloadIndex=true fsck --full --strict --no-dangling` dhe `git status --short --branch --untracked-files=all` | 0 për secilën. Dega `feature/hospitalflow-one-architecture` ka 44 skedarë të përditësuar dhe 13 të rinj për P14.01, krahas dy skedarëve mobile të mëparshëm. |

Raportet JSON të suitave dhe verifikimi i përputhshmërisë u ruajtën në `%TEMP%/hospitalflow-p1401-6zr5rdl188wdv9hpv8c5or`.

### Dështimet e vërejtura dhe korrigjimet

- `initdb` i nisur në sandbox u ndal me gabim të token-it Windows. Ekzekutimi i lejuar jashtë sandbox përdori klaster të izoluar në loopback dhe prodhoi manifestin.
- Dy auditimet fillestare në sandbox kthyen kodin 1 për qasjen te regjistri. Ekzekutimi i lejuar ndaj regjistrit zyrtar ktheu 0 dhe zero gjetje për të dyja.
- Prova e parë e fokusuar ktheu kodin 1. Pesë skenarë përdornin punonjësin për konfirmimin e marrjes dhe përballeshin me 403. Kontrolli i mbulimit dështoi si pasojë. Prova e korrigjuar përdor profesionistin e autorizuar të Care dhe ruan 403 si provë negative. Projeksioni i kthimit mbulon gjithashtu marrësin që duhet të lexojë planin e marrjes falë konfirmimit të daljes. Prova e korrigjuar kaloi 10 raste.
- Regresioni i plotë PostgreSQL zbuloi që manifesti i gjeneruar më herët mungonte kontrollin e lejeve të ndihmëses së kthimit. Rigjenerimi përditësoi metadatat e shtatë projeksioneve të reja. U riprovua e gjithë suita që lexon manifestin, me nëntë kalime dhe me krahasimin e plotë të aktivizuar.
- Verifikuesi i artefaktit provoi gabimisht një `.gitattributes` në rrënjë. Baza e commit-it përfshin `backend/.gitattributes`. Verifikuesi i korrigjuar kontrolloi mungesën e skedarit në rrënjë dhe atributet e të 34 migrimeve.

### Gjendja e bazës historike

Me migrimin 34, P14.01 ishte `PARTIAL` për TR-API-05. Care siguronte ekskluzivitetin e vendosjes aktive. Dy plane mund ta përfundonin lëvizjen fizike dhe dorëzimin për të njëjtin shtrat. Evidenca e mësipërme ruan rezultatin historik me daljen `1` të regresionit PostgreSQL dhe daljen `0` të riprovës së katalogut. P14.01.01 ka regresionin e vet të plotë.


## P14.01.01 — Rezervimi ekskluziv i shtratit

Prova e fokusuar mbi migrimin 34 riprodhoi dy kërkesa të autorizuara që mbërritën dhe regjistruan dorëzimin për të njëjtin shtrat. Vetëm `apply_transfer` dha konfliktin 409. Indeksi i Care mbulonte vendosjen aktive. Transporti ruante destinacionin si pjesë të planit. Kontrata Emergency i lidh rezervimet me dhomën dhe rastin hyrës. Equipment rezervon asete fizike. Për një shtrat të një plani Transport kërkohej regjistër që lidh pikërisht spitalin, kërkesën, revizionin, dhomën dhe shtratin.

### Pronësia dhe cikli

- `destination_reservations` përmban një rezervim të lidhur me revizionin dhe shtratin e planit përmes FK-së së përbërë. Dy indekse unike të pjesshme lejojnë një rezervim aktiv për shtrat dhe një për kërkesë. Rreshti ruan aktorin dhe kohën e marrjes dhe mbylljes. `destination_room_fences` ruan vetëm çelësin e dhomës për serializim. Vendosja e pacientit vazhdon t'i përkasë Care.
- `POST …/destination/reservation` përdor `planId`, `version`, `Idempotency-Key` dhe lejen efektive `transport.request.reschedule`. SQL kontrollon koordinatorin e departamentit të marrjes, episodin aktiv, vendosjen aktuale, planin efektiv, shtratin, topologjinë, okupimin, Emergency dhe Hygiene përpara regjistrimit të rezervimit. `confirm_pickup` mund të marrë rezervimin në të njëjtin transaksion për klientët që përdorin komandën ekzistuese. Marrja e regjistruar përmban rezervimin për rastin e përhershëm me shtrat.
- `GET …/destination/reservation` kërkon `transport.request.read` dhe autorizimin aktual për rastin. Projeksioni jep gjendjen për planin efektiv, përfshirë mbylljen, ose `reservation: null`. Historiku ekzistues shfaq eventet me ID-në e rezervimit. `legacy` shënon një rezervim të regjistruar nga migrimi për përgjegjësi fizike të mbartur.
- `reschedule` zëvendëson një rezervim aktiv bashkë me revizionin e planit. Destinacioni zëvendësues duhet të jetë shtrat i pranueshëm. Çdo dështim rivendos planin, rezervimin paraprak dhe efektet e transaksionit. `finish_transport` liron rezervimin me `CANCELLED` vetëm para marrjes. Pas marrjes, rezervimi dhe përgjegjësia ruhen deri në transferimin e autorizuar. `apply_transfer` konsumon rezervimin me `CONSUMED` brenda të njëjtit transaksion që thërret `move_encounter_internal`. Përgjegjësia e lëvizjes lirohet nga përfundimi vendas.
- Transferimi i përhershëm me shtrat përdor ciklin e rezervimit. Lëvizja e përkohshme dhe kthimi ruajnë shtratin e origjinës përmes udhëtimit dhe vendosjes ekzistuese të Care. Cikli përdor ngjarjet e Workflow dhe auditin e ruajtur, pa afat skadimi automatik.

### Garat dhe transaksionet

Shkrimet relevante marrin kyçjet ekzistuese të domenit dhe të topologjisë para shkrimit të rreshtit `destination_room_fences`. Care i rendit kyçjet e shtretërve sipas ID-së. Pastaj Transport, vendosja Care dhe rezervimi Emergency ndajnë pikën e serializimit për dhomën. Pas kyçjes, Transport kontrollon okupimin dhe rezervimin Emergency, Care kontrollon rezervimin e shtratit dhe Emergency kontrollon rezervimet e Transport në dhomë. Gardat e vendosjes dhe të rezervimit Emergency veprojnë në databazë. Shkrimi i rreshtit të kyçjes bën që një transaksion `REPEATABLE READ` me pamje të mëparshme të marrë `40001`. Mbyllja e rezervimit si pjesë e transferimit përpara shkrimit të vendosjes ndodh brenda të njëjtit transaksion. Dështimi në `COMMIT` ruan përgjegjësinë, rezervimin dhe vendosjen e origjinës, dhe rikthen claim-in, auditin dhe outbox-in. [Migrimi 35](../../backend/prisma/migrations/20261206170000_integrate_exclusive_transport_destination_reservations/migration.sql)

### Migrimi i përgjegjësisë ekzistuese

Migrimi `20261206170000_integrate_exclusive_transport_destination_reservations` me SHA-256 `8b6bf3b7812a15559413190c45da96cf157a5d1544dccba9be2bf83f1bf04306` regjistron një rezervim për transportin e përhershëm me shtrat, kur përgjegjësia fizike është regjistruar dhe transferimi në Care mbetet i pazbatuar. Evidenca e marrjes historike ruhet me aktorin e vet. Regjistrimi i rezervimit nga migrimi përdor `legacy`. Për dy lëvizje aktive që konkurrojnë për një shtrat, për një shtrat të zënë ose një rezervim Emergency të papajtueshëm, migrimi ndalet me `23514` për rakordim. Prova historike ushtron ndalimin e migrimit dhe ruajtjen e vendosjeve të të dyja kërkesave. [Prova historike](../../backend/test/database/internal-transport.db-spec.ts)

### Provat P14.01.01 në NestJS dhe PostgreSQL

| Skenari | Rezultati i kontrolluar |
| --- | --- |
| A | Dy plane konkurrente. Një rezervim aktiv para marrjes, një `409` dhe asnjë claim i humbësit. Marrja e humbësit refuzohet. |
| B | Care i pavarur refuzohet për shtratin e rezervuar. Gara e vërtetë lejon një fitues dhe një `409`. Pamja e vjetër SQL refuzohet me `40001`. |
| C | Rezervimi Emergency pengon rezervimin Transport. Rezervimi Transport pengon Emergency. Gara për dhomën lejon vetëm një fitues. |
| D | Zëvendësimi i dështuar ruan rezervimin, revizionin dhe versionin. Pas lirimit të shtratit tjetër, transaksioni regjistron rezervimin e ri dhe historikun `REPLACED`. |
| E | Anulimi para marrjes regjistron `CANCELLED` dhe liron shtratin. Anulimi dhe riplanifikimi pas marrjes refuzohen dhe rezervimi mbetet aktiv. |
| F | Transaksioni Care konsumon rezervimin, regjistron vetëm një vendosje aktive dhe ruan eventin `transport.destination.reservation.consumed`. |
| G | Dështimi i kontrolluar në `COMMIT` ruan rezervimin, vendosjen, përgjegjësinë, auditin dhe outbox-in. Claim-i rikthehet dhe përsëritja me të njëjtin çelës kalon pas heqjes së defektit testues. |
| H | Mohohen spitali tjetër, plani tjetër, infermieri i palidhur, caktimi i revokuar, anëtarësia e pezulluar, versioni i vjetër dhe shtrati joaktiv në marrje. |
| I | Dalja e përkohshme dhe kthimi ruajnë shtratin origjinal, kronologjinë e lëvizjes dhe vendosjen e Care. |

Prova e shtimit mbi bazën 34, përsëritja e vendosjes dhe prova e pronësisë së operacioneve në artefakt shtohen te skenarët A–I. [Provat P14.01.01](../../backend/test/database/transport-destination.db-spec.ts)


## Validimi përfundimtar P14.01.01

| Inventari | P14.01, migrimi 34 | P14.01.01, migrimi 35 |
| --- | ---: | ---: |
| Teste unitare | 290 | 290 |
| Teste HTTP E2E | 258 | 258 |
| Teste PostgreSQL | 751 | 762 |
| Identitete të verifikuara gjithsej | 1 299 | 1 310 |
| Dështuar / anashkaluar në provën përfundimtare | 0 / 0 pas konsolidimit | 0 / 0 |
| Operacione HTTP / shtigje OpenAPI | 309 / 270 | 311 / 271 |
| Migrime | 34 | 35 |
| Skema / tabela me RLS / politika | 17 / 247 / 263 | 17 / 249 / 265 |
| Foreign keys / kufizime të tjera / indekse | 634 / 3 159 / 849 | 638 / 3 174 / 856 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / identity-sync / notification-worker | 515 / 5 / 9 | 517 / 5 / 9 |
| Lidhje transaksionale | 250 | 252 |
| Gjetje të auditit të varësive të plota / runtime | 0 / 0 | 0 / 0 |

Të tria suitat e plota P14.01.01 dolën me kod `0`. Krahasimi ruajti të 1 299 identitetet, duke përdorur shtegun, emrin e suitës, titullin dhe shumësinë. Regresioni PostgreSQL numëron edhe 11 testet e reja, secilin një herë. Krahasimi i bazës P14.01 përdori provat e raportuara të ekzekutimit të plotë me kod `1` dhe riprovës së katalogut me kod `0`. Rezultati i ri PostgreSQL përdor vetëm ekzekutimin e plotë P14.01.01. Dy suitat historike të Transport ruajnë skenarët dhe pohimet e bazës me 34 migrime, përfshirë konfliktin e vonë. Suita e re ushtron migrimin 35 dhe kontratën e korrigjuar me artefaktin përfundimtar.

U krahasuan 34 migrimet historike byte për byte dhe 309 kontratat ekzistuese OpenAPI. U ruajtën nënshkrimet dhe grantet për 529 rutinat e kataloguara më parë. PostgreSQL 18.0 verifikoi vendosje të pastër, rritje mbi baza të populluara, përsëritje, rikuperim dhe krahasim bosh Prisma. Manifesti i katalogut, RLS-ja dhe kujdestaria e shkrimeve u kontrolluan në suitën e plotë. [Manifesti PostgreSQL](database-operation-manifest.json) · [OpenAPI](openapi.json)

Artefakti ka 1 239 skedarë të kompiluar dhe 132 paketa runtime. Inventari i skedarëve përputhet me `backend/dist` me SHA-256 `d40cf2eaa988a3222ddb97866e6de0751ae524525f464042d37481e429dc1781`. Provat HTTP përdorën të njëjtin artefakt të kompiluar dhe identitet sintetik. `GET /health` dhe `GET /health/ready` kthyen `200`. Swagger publik dhe rrugët testuese kthyen `404`.

### Komandat dhe kodet e daljes

| Kontrolli | Komanda | Kodi dhe rezultati |
| --- | --- | --- |
| Build dhe gjenerim | `npm.cmd run build`, me `npm run prisma:generate` nga `prebuild` | 0. Prisma Client 7.10.1 dhe NestJS. |
| Skema | `npm.cmd run prisma:validate` | 0. |
| Lint dhe TypeScript | `npm.cmd run lint`, `node node_modules/typescript/bin/tsc --noEmit --incremental false` dhe `npx.cmd --no-install tsc --noEmit` nga `mobile` | 0 për secilën. |
| Njësitë | `node node_modules/vitest/vitest.mjs run --reporter=dot --reporter=json --outputFile.json=<raporti>` | 0. 290 teste në 30 skedarë. |
| HTTP | `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter=dot --reporter=json --outputFile.json=<raporti>` | 0. 258 teste në 23 skedarë. |
| PostgreSQL | `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 4 --reporter=default --reporter=json --outputFile.json=<raporti>` | 0. 762 teste në 40 skedarë. |
| Migrimet dhe diff | `prisma migrate deploy` në fixture të pastra dhe të populluara, `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` dhe `pg_dump` / `pg_restore` në loopback | 0. |
| OpenAPI | `node scripts/openapi.mjs generate`, `validate` dhe `check` | 0 për secilën. |
| Lejet dhe lidhjet | `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 për të dyja. |
| Artefakti | `npm.cmd run prepare:runtime -- <artefakti>` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache <cache>` | 0 për të dyja. |
| Siguria e varësive | `npm.cmd audit --registry=https://registry.npmjs.org --json` dhe `npm.cmd audit --omit=dev --registry=https://registry.npmjs.org --json` | 0 për të dyja. Zero gjetje. |
| Inventari dhe përputhja | `node verify-p140101.mjs <provat-P14.01.01> <provat-P14.01> final` | 0. |
| Git | `git diff --check`, `git fsck --full --strict --no-dangling` dhe `git status --short --branch --untracked-files=all` | 0 për secilën. |

Raportet JSON, artefakti dhe prova e krahasimit ndodhen në `%TEMP%/hospitalflow-p1401-p140101-214d1a1847544c208e54f394b46517fe`. Migrimi përfundimtar `20261206170000_integrate_exclusive_transport_destination_reservations` ka SHA-256 `8b6bf3b7812a15559413190c45da96cf157a5d1544dccba9be2bf83f1bf04306`.

### Dështimet e vërejtura gjatë verifikimit

- Prova historike e fokusuar riprodhoi me kod `0` konfliktin e vonë të migrimit 34. Gjatë provës së fokusuar pas implementimit, përsëritja e migrimit 34 dështoi me `EEXIST` sepse fixture-i krijonte dosjen e konfigurimit dy herë. Fixture-i tani ripërdor konfigurimin e verifikuar. Të 11 testet e reja kaluan në atë provë dhe u ekzekutuan përsëri në regresionin e plotë.
- Prova e hershme vetëm për restaurimin dështoi sepse filtri la jashtë skenarin që përgatit eventin e materializuar. Suita e plotë e katalogut kaloi 9 teste, përfshirë restaurimin dhe diff-in.
- Ekzekutimi i parë i plotë PostgreSQL P14.01.01 me `--maxWorkers 3` doli me `1`, me 761 kalime. Testi historik i migrimit 21 krahasoi klasterin e asaj faze me metadata që përfshinin tabelat e migrimit 35. `Prisma migrate diff` ktheu `2`. Testi tani projekton modelin e fazës 21 duke hequr vetëm shtesat e përcaktuara nga migrimet pasuese. Kontrolli i diff-it bosh dhe të gjitha pohimet historike mbetën aktive. Rezultati përfundimtar vjen nga një ekzekutim i ri i të gjithë regresionit.

- Një ekzekutim HTTP paralel me suitat e tjera doli me `1` pas skadimit të një testi të inventarit të rrugëve në 5 sekonda. Ekzekutimi i ri i të gjithë suitës HTTP me `--maxWorkers 2` doli me `0` dhe 258 kalime. Afatet dhe pohimet e testeve u ruajtën.

### Përfundimi teknik dhe dorëzimi

P14.01.01 dhe P14.01 i konsoliduar janë `PASS` për të 20 kriteret e katalogut. Migrimi ndërpret vendosjen kur përgjegjësitë e mbartura konkurrojnë për shtratin ose konfliktuojnë me okupimin dhe Emergency. Çdo zgjidhje në një mjedis me të dhëna reale kërkon rakordim operacional përpara migrimit. Provat sintetike verifikojnë kontratën e softuerit. Pranimi klinik dhe transporti fizik mbeten jashtë provës.

`HEAD` mbetet `c55a95b3afc0c4579aa1a655d743c0b6d9aba867` në `feature/hospitalflow-one-architecture`. Ruajtja e dy skedarëve ekzistues mobile dhe atributeve të migrimeve u provua me SHA-256. P14.01 dhe korrigjimi mbeten lokalë. INT-01 ka kontratat dhe rezultatet për verifikim të pavarur. Handoff-i P14.02 ruan autoritetin e Equipment mbi asetet dhe rezervimet e pajisjeve. Të dyja paketat pasuese mbeten në pritje të autorizimit.
