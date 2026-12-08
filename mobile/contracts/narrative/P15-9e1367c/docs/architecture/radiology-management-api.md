# P14.04 — Menaxhimi radiologjik

**Pranimi lokal inxhinierik — PASS, 20/20.** Provat përdorën PostgreSQL 18 të izoluar, autentikim sintetik HTTPS dhe artefaktin e kompiluar. Dorëzimi teknik për P14.05 është dokumentuar.

## Katalogu teknik i pranimit

- RAD-API-01 — Production Radiology Management module.
- RAD-API-02 — Authorized Radiology procedure catalog and revision retrieval.
- RAD-API-03 — Authorized Radiology order and order-item management.
- RAD-API-04 — Patient, encounter and requesting-professional integrity.
- RAD-API-05 — Authorized examination scheduling and timezone integrity.
- RAD-API-06 — Canonical equipment eligibility and temporal reservation integrity.
- RAD-API-07 — Concurrent allocation and active-use overrun protection.
- RAD-API-08 — Internal Transport and patient-arrival integration.
- RAD-API-09 — Authorized examination preparation and readiness.
- RAD-API-10 — Human-authorized examination execution lifecycle.
- RAD-API-11 — Equipment interruption and active-responsibility protection.
- RAD-API-12 — Authorized patient return and Care placement preservation.
- RAD-API-13 — Authorized report registration and immutable version integrity.
- RAD-API-14 — Independent report verification and self-verification prevention.
- RAD-API-15 — Authorized exact-version report release and correction.
- RAD-API-16 — Clinical acknowledgement and effective-report version protection.
- RAD-API-17 — Authorized history, cancellation and final closure safeguards.
- RAD-API-18 — Contextual authorization, privacy and hospital isolation.
- RAD-API-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity.
- RAD-API-20 — Production API, OpenAPI, complete regression and P14.05 handoff.

Gjurmueshmëria RD-01–RD-13 përdor kërkesat origjinale të [bazës P02.10.05](radiology-coordination.md).


## Kontrata e implementimit

`RadiologyManagementModule` regjistron API-në nën `/api/v1/hospitals/radiology`. POST-et përdorin `Idempotency-Key` UUID, DTO strikte dhe, kur kontrata native e kërkon, versionin e porosisë ose të përkufizimit të katalogut. Çdo komandë kthen ID-në native me status 200. Adapterët përdorin SQL fiks me parametra dhe `ContextualOperationService`. Komandat verifikojnë lejen dhe rolin kontekstual para përdorimit të rezultatit idempotent. Riprovimi automatik i mutacioneve është i çaktivizuar. [Udhëzuesi i operacioneve](domain-api-implementation-guide.md)

Lista e porosive kufizohet te kujdesi aktiv ose departamenti i Radiology me lejen përkatëse. Lista e raporteve efektive dhe historike i shërben ekipit aktual Care. Autori i caktuar mund të lexojë draftin e vet. Verifikuesi i specializuar sheh versionet e dorëzuara. Leximet e kufizuara përdorin projeksione të emërtuara. Kur zbatohet faqosja, `CursorCodec` lidh kursorin me subjektin, spitalin, anëtarësinë, koleksionin, renditjen dhe filtrat. SQL merr deri në 101 rreshta për të kthyer një faqe deri në 100. Raportet kthehen vetëm nga projeksionet e autorizuara të versionit ose publikimit. Historiku operacional kthen ID, lloj ngjarjeje, burim dhe kohë.

### Katalogu, porositë dhe planifikimi

Katalogu aktiv projekton revizionin më të fundit të publikuar. Leximi i revizionit ekzakt përfshin kërkesat e përgatitjes, modalitetin, kohëzgjatjen dhe kategorinë dhe aftësinë e pajisjes. Porosia pranon një deri në 32 tipe të ndryshme dhe prioritetin operativ. Mjeku duhet të ketë kontekst në departamentin burimor dhe në episod. Secili artikull lidhet me revizion të pandryshueshëm dhe merr shqyrtim të veçantë. Anulimi i artikullit kërkon punë të panisur dhe orar të zgjidhur. Menaxhimi i mëtejshëm i prioritetit dhe eskalimi i përgjithshëm Workflow përjashtohen nga kontrata native për kërkesat Radiology. Eskalimet e udhëtimit përdorin kontratën ekzistuese Internal Transport.

`startsAt` ruan offset-in origjinal deri te `hospitalflow_appointments.time_input`. Kjo rutinë përdor zonën autoritative të spitalit nga INT-01 dhe refuzon orën lokale me offset të papajtueshëm. Datat në përgjigje serializohen në UTC. Planifikimi dhe riplanifikimi përdorin autoritetin e rezervimit Equipment dhe intervalin `[start,end)`. PostgreSQL kontrollon pajisjen, aftësinë, vendndodhjen, dhomën, operatorin dhe versionin në transaksion. Projeksioni i kandidatëve përdoret për përzgjedhje. Rezervimi është kontrolli vendimtar. Riplanifikimi ruan orarin e mëparshëm dhe zëvendëson rezervimin në të njëjtin transaksion. [INT-01](shared-contract-integration-int-01.md) · [P14.02](equipment-maintenance-management-api.md)

### Përgjegjësia, përgatitja dhe ekzekutimi

`link_transport` fikson drejtimin dhe revizionin e planit ekzakt të Internal Transport për pacientin, episodin dhe dhomën. Krijimi i udhëtimit, marrja, lëvizja, dorëzimi dhe kthimi kalojnë përmes API-së ekzistuese të Transport. Mbërritja Radiology është evidencë e veçantë. Projeksioni i përgatitjes tregon evidencën e fundit për çdo kërkesë, kohën e skadimit kur është konfiguruar dhe vendimin njerëzor për ekzaminimin. `start_exam` kontrollon mbërritjen, praninë, dorëzimin, përgatitjen, vendimin aktual, operatorin dhe rezervimin. Përfundimi eksplicit liron rezervimin e pajisjes dhe lejon kthimin sipas kontratës së Transport. Origjina e vendosjes Care dhe alokimi i shtratit mbeten aktivë gjatë lëvizjes së përkohshme. [P14.01 dhe P14.01.01](internal-patient-transport-api.md)

Kufizimi teknik para nisjes projekton `REVIEW_REQUIRED` dhe bllokon nisjen. Gjatë përdorimit projekton `INTERRUPTION_REQUIRED`. Regjistrimi eksplicit i ndërprerjes mban rezervimin, operatorin, dhomën dhe përgjegjësinë aktive. Skadimi i intervalit e projekton mbajtjen fizike si `OVERRUN`. Aktivizimi i papajtueshëm refuzohet deri në lirimin autoritativ. Dispozicioni pas një ndërprerjeje të pazgjidhur kërkon politikë të autorizuar institucionale. Kthimi i zakonshëm pas ekzaminimit të përfunduar vazhdon pavarësisht fazës së raportit.

### Versionet, publikimi dhe konfirmimi

Regjistrimi i studimit ruan vetëm metadata dhe referencën ekzakte të ekzaminimit të përfunduar. Raporti pranon tekst të dhënë nga autori i caktuar, me referencë studimi kur e kërkon revizioni. Pavarësia e verifikimit, refuzimi, korrigjimi, ridorëzimi dhe publikimi përdorin rutinat ekzistuese. Publikimi bëhet vetëm për versionin ekzakt të verifikuar dhe ruan historikun e versioneve paraprake. Metadata e referencës së jashtme nuk kryen lidhje rrjeti ose lexim imazhesh.

RD-12 dhe RD-13 kërkojnë lidhjen e konfirmimit me aktorin dhe publikimin efektiv. Konfirmimi klinik përdor `acknowledge_report`, me lejen ekzistuese dhe marrëdhënien Care aktive. Leximi dhe `acknowledge` i Communication kanë evidencë të veçantë. `important` dhe një afat detyrues në Communication nuk përcaktojnë politikë klinike për raportin. Baza Radiology e përcakton konfirmimin të pavarur nga mbyllja administrative. Për këtë arsye migrimi 40 ruan politikën ekzistuese. `close_request` kërkon publikim ose dispozicion për çdo artikull, rezervime të zgjidhura dhe dispozicion për korrigjimet pezull. Korrigjimi i një raporti të publikuar kërkon version dhe verifikim të ri. Publikimi korrigjues mbetet pa konfirmim derisa aktori ta konfirmojë shprehimisht. Konfirmimi i mëparshëm dhe gjendja terminale e porosisë ruhen. Aktorët për raportet e vonuara pas mbylljes së episodit dhe çdo kusht i ri për konfirmim kërkojnë politikë institucionale.

## Inventari HTTP–SQL

Të gjitha rutinat në tabelë janë në `hospitalflow_radiology`. Kur kolona përmban dy leje të lidhura me `+`, operacioni kërkon të dyja. Lejet e leximit të versioneve janë alternativa, me kushtet respektive të autorit dhe verifikuesit të kontrolluara në SQL.

| HTTP | OpenAPI operationId | PostgreSQL | Lejet |
| --- | --- | --- | --- |
| GET `/departments/{departmentId}/catalog` | `readRadiologyCatalog` | `read_api_catalog` | `radiology.catalog.read` |
| GET `/orders` | `readRadiologyOrders` | `read_api_orders` | `radiology.request.read` |
| GET `/items/{itemId}/equipment-candidates` | `readRadiologyCandidates` | `read_api_candidates` | `radiology.equipment.reserve` |
| GET `/items/{itemId}/schedules` | `readRadiologySchedules` | `read_api_schedules` | `radiology.history.read` |
| GET `/executions/{executionId}/studies` | `readRadiologyStudies` | `read_api_studies` | `radiology.study.register` |
| GET `/items/{itemId}/report-versions` | `readRadiologyVersions` | `read_api_versions` | `radiology.report.record` ose `radiology.report.verify` |
| GET `/orders/{orderId}/releases` | `readRadiologyReleases` | `read_api_releases` | `radiology.report.read.released` |
| GET `/orders/{orderId}/history` | `readRadiologyHistory` | `read_api_history` | `radiology.history.read` |
| GET `/catalog/revisions/{revisionId}` | `readRadiologyRevision` | `read_api_revision` | `radiology.catalog.read` |
| GET `/orders/{orderId}` | `readRadiologyOrder` | `read_api_orders` | `radiology.request.read` |
| GET `/orders/{orderId}/items` | `readRadiologyItems` | `read_items` | `radiology.request.read` |
| GET `/schedules/{scheduleId}/preparation` | `readRadiologyPreparation` | `read_api_preparation` | `radiology.request.read` |
| GET `/schedules/{scheduleId}/transport-links` | `readRadiologyTransportLinks` | `read_transport` | `radiology.history.read` |
| POST `/departments/{departmentId}/catalog` | `configureExaminationRadiology` | `configure_examination` | `radiology.catalog.manage` |
| POST `/catalog/types/{typeId}/revisions` | `publishExaminationRadiology` | `publish_examination` | `radiology.catalog.manage` |
| POST `/orders` | `createOrderRadiology` | `create_request` | `radiology.request.create` |
| POST `/items/{itemId}/review` | `reviewItemRadiology` | `review_item` | `radiology.request.review` |
| POST `/items/{itemId}/cancellation` | `cancelItemRadiology` | `cancel_item` | `radiology.request.cancel` |
| POST `/orders/{orderId}/completion` | `closeOrderRadiology` | `close_request` | `radiology.request.complete` |
| POST `/items/{itemId}/assignments` | `assignOperatorRadiology` | `assign_operator` | `radiology.examination.assign` |
| POST `/items/{itemId}/assignments/{assignmentId}/response` | `respondAssignmentRadiology` | `respond_assignment` | `radiology.examination.accept` |
| POST `/items/{itemId}/schedules` | `scheduleExamRadiology` | `schedule_exam` | `radiology.schedule.create` + `radiology.equipment.reserve` |
| POST `/items/{itemId}/rescheduling` | `rescheduleExamRadiology` | `reschedule_exam` | `radiology.schedule.reschedule` + `radiology.equipment.reserve` |
| POST `/schedules/{scheduleId}/disposition` | `cancelScheduleRadiology` | `cancel_schedule` | `radiology.schedule.reschedule` |
| POST `/schedules/{scheduleId}/preparation` | `recordPreparationRadiology` | `record_preparation` | `radiology.preparation.record` |
| POST `/schedules/{scheduleId}/clearance` | `recordClearanceRadiology` | `record_clearance` | `radiology.examination.authorize` |
| POST `/schedules/{scheduleId}/transport-links` | `linkTransportRadiology` | `link_transport` | `radiology.transport.coordinate` |
| POST `/schedules/{scheduleId}/arrival` | `confirmArrivalRadiology` | `confirm_arrival` | `radiology.arrival.confirm` |
| POST `/schedules/{scheduleId}/start` | `startExamRadiology` | `start_exam` | `radiology.examination.execute` |
| POST `/executions/{executionId}/outcome` | `endExamRadiology` | `end_exam` | `radiology.examination.complete` |
| POST `/executions/{executionId}/studies` | `registerStudyRadiology` | `register_study` | `radiology.study.register` |
| POST `/items/{itemId}/reporter` | `assignReporterRadiology` | `assign_reporter` | `radiology.report.assign` |
| POST `/items/{itemId}/report-versions` | `recordReportRadiology` | `record_report` | `radiology.report.record` |
| POST `/items/{itemId}/corrections` | `correctReportRadiology` | `correct_report` | `radiology.report.correct` |
| POST `/report-versions/{versionId}/submission` | `submitReportRadiology` | `submit_report` | `radiology.report.record` |
| POST `/report-versions/{versionId}/verification` | `verifyReportRadiology` | `verify_report` | `radiology.report.verify` |
| POST `/report-versions/{versionId}/release` | `releaseReportRadiology` | `release_report` | `radiology.report.release` |
| POST `/releases/{releaseId}/acknowledgement` | `acknowledgeReportRadiology` | `acknowledge_report` | `radiology.report.acknowledge` |

## Migrimi dhe kufijtë e principalëve

Migrimi 40 `20261207200000_integrate_radiology_management_contracts` shton dhjetë projeksione `SECURITY DEFINER` vetëm për runtime dhe një kontroll privat të kufirit të faqes. `search_path` është `pg_catalog, pg_temp`. Në bazën 39, principali runtime mori `42501` për leximin direkt të porosive, orareve, evidencave të përgatitjes, ekzekutimeve, versioneve, publikimeve dhe konfirmimeve. Thirrja e projeksionit për përgatitje ktheu `42883`. Komandat ekzistuese mjaftonin për shkrimet. Migrimi nuk ndryshon Prisma, tabelat, marrëdhëniet, kufizimet, indekset, politikat RLS, rolet ose lejet. SHA-256 `8276faa35ffd7958b1e7ab1ea067cec0f05a167aa133e2d44658a01e1fd8a202`. [Migrimi](../../backend/prisma/migrations/20261207200000_integrate_radiology_management_contracts/migration.sql)

## Dorëzimi për P14.05 Pharmacy

Pharmacy mund të ripërdorë kontekstin spitalor dhe identitetin e verifikuar të pacientit, episodit dhe profesionistit nga Care. Përmbajtja klinike dhe dëshmia e vendimit duhet të mbajnë versionin dhe autorin origjinal. Verifikimi i pavarur dhe publikimi i evidencës mbeten hapa të shprehur. Burimet fizike dhe përgjegjësitë operative duhen zgjidhur përmes kontratës vendase të domenit përkatës. Loti, rezerva dhe regjistri i lëvizjeve i përkasin Pharmacy. P14.05 kërkon autorizim të vetin. [Baza Pharmacy](pharmacy-coordination.md)


## Gjurmueshmëria RD-01–RD-13

| RD | Kërkesa burimore dhe kontrata | Prova |
| --- | --- | --- |
| RD-01 | Katalog aktiv, revizion historik dhe kërkesa përgatitjeje. `read_api_catalog`, `read_api_revision`, `configure_examination`, `publish_examination`. | A siguron zgjedhjen e revizionit, lejen dhe ruajtjen pas çaktivizimit. |
| RD-02 | Porosia e mjekut me Care, pacient, episod, artikuj dhe prioritet. `create_request`. | A provon pacientin e saktë, artikujt e ndryshëm dhe refuzimin e porosisë së palidhur. |
| RD-03 | Shqyrtim individual, caktim operatori dhe autor i veçantë. `review_item`, `assign_operator`, `respond_assignment`, `assign_reporter`. | A, D dhe H ruajnë vendimin, arsyen, pranimin e operatorit dhe autorin. |
| RD-04 | Planifikim e riplanifikim me zonë spitali dhe rollback të burimeve. `schedule_exam`, `reschedule_exam`, `read_api_schedules`. | B dhe K provojnë offset-in, konkurrencën dhe rollback-un. RD-04/05 në PostgreSQL provojnë intervalet ngjitur dhe DST. |
| RD-05 | Aftësi, konfirmim, aktivizim dhe rezervim kanonik. `read_api_candidates`, `equipment.plan_slot`, `equipment.reservation_phase`. | B, C, F dhe L, plus provat native Transport, Laboratory dhe mirëmbajtje. |
| RD-06 | Plan ekzakt i vajtjes dhe kthimit me alokimin Care të ruajtur. `link_transport`, `read_transport`. | D/E/G kryen vajtjen dhe kthimin nga API-ja P14.01 dhe verifikon shtratin origjinal. |
| RD-07 | Konfirmim i mbërritjes për pacientin, episodin dhe dhomën. `confirm_arrival`. | D provon refuzimin para mbërritjes dhe evidencën para përgatitjes. |
| RD-08 | Evidencë përgatitjeje, leje njerëzore, operator dhe nisje. `record_preparation`, `record_clearance`, `start_exam`. | D/E demonstron nisjen pas dorëzimit me provat e sakta, pas tentativave të refuzuara. |
| RD-09 | Përfundim eksplicit ose ndërprerje e autorizuar. `end_exam`. | C/F verifikon `OVERRUN`, konfliktin teknik, `INTERRUPTED` dhe mbajtjen. E/G verifikon përfundimin dhe lirimin. |
| RD-10 | Referencë e ekzaminimit të saktë, autor i caktuar dhe version. `register_study`, `record_report`, `submit_report`. | H provon studimin, autorin, draftin dhe referencën e saktë. |
| RD-11 | Vendim i pavarur dhe publikim efektiv i versionit të miratuar. `verify_report`, `release_report`. | H/I provon refuzimin, ridorëzimin, vetëverifikimin e refuzuar dhe publikimin. |
| RD-12 | Korrigjim me lidhje në publikimin efektiv dhe konfirmim më vete. `correct_report`, `acknowledge_report`. | I/J verifikon versionin e ri, ruajtjen e historikut dhe konfirmimin ekzakt pas korrigjimit. |
| RD-13 | Historik dhe projeksione të autorizuara, izolim spitali dhe faqe. `read_api_history`, `read_api_releases`, `read_api_versions` dhe RLS. | J/K dhe katalogu i principalëve provojnë ndarjen nga Communication, revokimin, kursorin dhe kufirin e spitalit. |

Ka prova për sjelljen inxhinierike të katalogut, pajisjeve dhe roleve sintetike. Katalogu klinik i miratuar, identifikimi fizik, protokollet e përgatitjes, validimi i pajisjeve, RIS/PACS, licencimi dhe politika e raporteve të vonuara mbeten punë institucionale. [Kërkesat burimore](radiology-coordination.md#gjurmueshmëria-rd-01rd-13)


## Dështimet e vërejtura dhe korrigjimet

- Krahasimi i parë i katalogut doli me kod 1 sepse krahasuesi përdorte objektin e plotë të PostgreSQL kundrejt projeksionit të ruajtur në manifest. Krahasuesi u përshtat me formatin e manifestit dhe provoi identitetin e të gjitha seksioneve paraprake përpara aplikimit të migrimit.
- Prova e synuar PostgreSQL dha 40 kalime dhe një dështim me kod 1. Të tetë provat e reja të HTTP kaluan. Lista e saktë e rutinave të lejuara në testin ekzistues mbulonte vetëm bazën e mëparshme. Përditësimi shtoi dhjetë projeksionet e miratuara dhe ruajti pohimet mbi RLS, grantet, `search_path` dhe kufizimet kanonike.
- Regresioni i parë HTTP E2E dha 257 kalime dhe një dështim me kod 1. Kontrolli i rrugëve publike kërkonte shtimin eksplicit të 31 rrugëve Radiology në listën e lejuar. Prova vazhdon të refuzojë rrugët e tjera.
- Regresioni i parë i plotë PostgreSQL dha 799 kalime dhe një dështim me kod 1. Përditësimi i pritshmërisë nga 39 në 40 migrime preku gabimisht pohimin e veçantë për 39 operacionet Equipment. Pritshmëria Equipment u rikthye në 39, pa ndryshuar asnjë operacion ose kusht të provës. Të 41 provat Radiology kaluan në këtë ekzekutim.

## Matrica e pranimit inxhinierik

| Kriteri | Kontrata | Leja dhe konteksti | Evidenca pozitive dhe negative | Skenari | Statusi |
| --- | --- | --- | --- | --- | --- |
| RAD-API-01 | Moduli, të katër kontrollorët dhe inventari OpenAPI | Bearer, anëtarësi aktive dhe leje për metodën | Të 38 operacionet kryhen me artefaktin runtime. Rrugët e provave, Swagger dhe OpenAPI publik refuzohen. | [runtime](../../backend/test/database/radiology.db-spec.ts#L4881) | PASS |
| RAD-API-02 | `GET /departments/{departmentId}/catalog`, `GET /catalog/revisions/{revisionId}` → `read_api_catalog`, `read_api_revision` | `radiology.catalog.read` dhe staf aktiv në spital | Revizioni i fiksuar lexohet pas çaktivizimit. Spitali i huaj dhe kursori i departamentit tjetër refuzohen. | [A](../../backend/test/database/radiology.db-spec.ts#L3816) | PASS |
| RAD-API-03 | `POST /orders`, `POST /items/{itemId}/review`, `GET /orders/{orderId}/items` → `create_request`, `review_item`, `read_items` | `radiology.request.create`, `review`, `read`. Mjeku Care dhe departamenti Radiology i porosisë | Artikuj të ndryshëm dhe vendim individual. UUID i dyfishuar dhe shqyrtimi i papërshtatshëm nuk kalojnë. | [A](../../backend/test/database/radiology.db-spec.ts#L3816) | PASS |
| RAD-API-04 | `POST /orders`, `GET /orders/{orderId}` → `create_request`, `read_api_orders` | Mjek aktual me `radiology.request.create`, burimi dhe episodi. Lexuesi i autorizuar | Kthehen pacienti, episodi dhe profesionisti i saktë. Kombinimi i gabuar ose mjeku i palidhur refuzohet. | [A](../../backend/test/database/radiology.db-spec.ts#L3816) | PASS |
| RAD-API-05 | `POST /items/{itemId}/schedules`, `/rescheduling` → `schedule_exam`, `reschedule_exam`, `time_input` | `radiology.schedule.create` ose `reschedule` bashkë me `radiology.equipment.reserve` dhe departamentin | Koha Berlin projektohet në UTC. Offset-i i gabuar refuzohet. Riplanifikimi ruan versionin e vjetër. | [B](../../backend/test/database/radiology.db-spec.ts#L3957) | PASS |
| RAD-API-06 | `GET /items/{itemId}/equipment-candidates`, `POST /items/{itemId}/schedules` → `read_api_candidates`, `schedule_exam` | `radiology.equipment.reserve`, Radiology në departamentin e porosisë | Kandidatët dhe rezervimi përdorin asetin kanonik. Aseti i papërshtatshëm dhe rezervimi i mbivendosur refuzohen. | [B](../../backend/test/database/radiology.db-spec.ts#L3957) | PASS |
| RAD-API-07 | `POST /items/{itemId}/schedules`, `GET /items/{itemId}/schedules` → `schedule_exam`, `read_api_schedules`, `reservation_phase` | Lejet e planifikimit dhe `radiology.history.read` | Një rezervim fiton garën. `OVERRUN` pengon alokimin tjetër edhe pasi intervali kalon. | [CF](../../backend/test/database/radiology.db-spec.ts#L4090) | PASS |
| RAD-API-08 | `POST /schedules/{scheduleId}/transport-links`, `/arrival` → `link_transport`, `confirm_arrival` | `radiology.transport.coordinate` në Care dhe `radiology.arrival.confirm` në departament | Plani ekzakt lidhet dhe mbërritja ruhet. Mbërritja para provës së Transport refuzohet. | [DEG](../../backend/test/database/radiology.db-spec.ts#L4230) | PASS |
| RAD-API-09 | `GET/POST /schedules/{scheduleId}/preparation`, `POST .../clearance` → `read_api_preparation`, `record_preparation`, `record_clearance` | `radiology.request.read`, `preparation.record`, `examination.authorize` dhe konteksti aktiv | Evidenca dhe vendimi ruhen veçmas. Specialisti i pakualifikuar dhe nisja para plotësimit refuzohen. | [DEG](../../backend/test/database/radiology.db-spec.ts#L4230) | PASS |
| RAD-API-10 | `POST /schedules/{scheduleId}/start`, `POST /executions/{executionId}/outcome` → `start_exam`, `end_exam` | `radiology.examination.execute` dhe `complete` për operatorin e caktuar | Operatori nis vetëm me përgatitje, vendim dhe dorëzim. Përfundimi eksplicit liron pajisjen. | [DEG](../../backend/test/database/radiology.db-spec.ts#L4230) | PASS |
| RAD-API-11 | `GET /orders/{orderId}/items`, `POST /executions/{executionId}/outcome` → `read_items`, `end_exam` | `radiology.request.read`, `examination.complete` dhe kufiri kanonik Equipment | `INTERRUPTION_REQUIRED` bëhet `INTERRUPTED`. Përfundimi rutinë, studimi dhe mbyllja refuzohen gjatë mbajtjes. | [CF](../../backend/test/database/radiology.db-spec.ts#L4090) | PASS |
| RAD-API-12 | `GET/POST /schedules/{scheduleId}/transport-links` dhe API-ja P14.01 → `read_transport`, `link_transport`, `create_return` | Care aktual dhe pjesëmarrësit e udhëtimit. `radiology.transport.coordinate` ose `history.read` | Kthimi përfundon para publikimit. Nisja e kthimit gjatë ekzaminimit refuzohet dhe shtrati origjinal ruhet. | [DEG](../../backend/test/database/radiology.db-spec.ts#L4230) | PASS |
| RAD-API-13 | `GET/POST /executions/{executionId}/studies`, `GET/POST /items/{itemId}/report-versions` → `register_study`, `record_report`, `read_api_studies`, `read_api_versions` | `radiology.study.register`, `report.record` me autor të caktuar ose verifikues i autorizuar për lexim | Identitet i saktë, version i pandryshueshëm dhe draft i kufizuar. Studimi i pacientit tjetër refuzohet. | [HIJ](../../backend/test/database/radiology.db-spec.ts#L4487) | PASS |
| RAD-API-14 | `POST /report-versions/{versionId}/verification` → `verify_report` | `radiology.report.verify` dhe specializimi aktiv. Aktor i ndryshëm nga autori | Vendimi i refuzimit dhe miratimi ruhen. Vetëverifikimi refuzohet. | [HIJ](../../backend/test/database/radiology.db-spec.ts#L4487) | PASS |
| RAD-API-15 | `POST /report-versions/{versionId}/release`, `POST /items/{itemId}/corrections` → `release_report`, `correct_report` | `radiology.report.release` ose `report.correct`, autoritet dhe identitet ekzakt i versionit | Publikohet vetëm version i miratuar. Korrigjimi i autorizuar nuk trashëgon konfirmimin dhe nuk rihap porosinë. | [HIJ](../../backend/test/database/radiology.db-spec.ts#L4487) | PASS |
| RAD-API-16 | `POST /releases/{releaseId}/acknowledgement`, `GET /orders/{orderId}/releases` → `acknowledge_report`, `read_api_releases` | `radiology.report.acknowledge`, `report.read.released` dhe Care aktual | Vetëm konfirmimi ekzakt shkruan evidencë. Versioni i zëvendësuar refuzohet. Afati Communication i përket njoftimit. Mbyllja ndjek kushtet native. | [HIJ](../../backend/test/database/radiology.db-spec.ts#L4487) | PASS |
| RAD-API-17 | `GET /orders/{orderId}/history`, `POST /items/{itemId}/cancellation`, `POST /orders/{orderId}/completion` → `read_api_history`, `cancel_item`, `close_request` | `radiology.history.read`, `request.cancel`, `request.complete` me Care ose departament | Anulimi i artikullit të panisur dhe mbyllja e zgjidhur kalojnë. Pajisja e mbajtur, korrigjimi pezull dhe mungesa e dispozicionit bllokojnë. | [A](../../backend/test/database/radiology.db-spec.ts#L3816), [C/F](../../backend/test/database/radiology.db-spec.ts#L4090), [K](../../backend/test/database/radiology.db-spec.ts#L4684) | PASS |
| RAD-API-18 | Projeksionet e kufizuara, `ContextualOperationService` dhe RLS | Kufiri hospital ↔ membership ↔ burim me rolin kontekstual native | Spitali tjetër, mjeku pa Care, revokimi dhe zëvendësimi i kursorit refuzohen. | [K](../../backend/test/database/radiology.db-spec.ts#L4684) | PASS |
| RAD-API-19 | Mutacionet e versionuara dhe idempotenca native, rezervimi i përbashkët Equipment | Lejet e çdo operacioni dhe kyçjet native | Gara ruan një fitues. Dështimi në outbox rikthen orarin, rezervimin, eventin dhe pretendimin. Ruhet përjashtimi Laboratory, Transport dhe Emergency. | [B](../../backend/test/database/radiology.db-spec.ts#L3957), [K](../../backend/test/database/radiology.db-spec.ts#L4684), [L](../../backend/test/database/radiology.db-spec.ts#L4837) | PASS |
| RAD-API-20 | Artefakti runtime, OpenAPI 3.1.2, migrimi 40 dhe dorëzimi Pharmacy | Principalë të izoluar dhe autentikim sintetik HTTPS | Kontratat ekzistuese krahasohen për përputhje të plotë. Validimi klinik dhe fizik mbetet jashtë paketës. | [runtime](../../backend/test/database/radiology.db-spec.ts#L4881) | PASS |

## Inventari para dhe pas

| Inventari | P14.03 | P14.04 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 389 / 338 | 427 / 369 |
| Lexime / komanda të reja Radiology | 0 / 0 | 13 / 25 |
| Migrime / skema domeni | 39 / 17 | 40 / 17 |
| Tabela RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 639 / 3,175 / 856 | 639 / 3,175 / 856 |
| Funksione runtime / identity-sync / worker | 536 / 5 / 9 | 546 / 5 / 9 |
| Lidhje transaksionale | 330 | 368 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |

## Regjistri i validimit

| Komanda ose kontrolli | Kodi | Evidenca |
| --- | ---: | --- |
| `npm.cmd test` | 0 | 293 teste të kaluara në 32 skedarë. |
| `npm.cmd run test:e2e` | 0 | 258 teste të kaluara në 23 skedarë. |
| `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile.json=<raporti>` | 0 | 800 teste në 42 skedarë, me tre worker dhe artefaktin final. Të 41 provat Radiology kaluan, përfshirë tetë provat e reja. |
| `npm.cmd run lint` dhe `npx.cmd tsc --noEmit` në backend dhe mobile | 0 | Kontrolli statik kaloi. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma është e vlefshme. |
| `npm.cmd run openapi:check`, `npm.cmd run openapi:validate` dhe `node scripts/openapi.mjs generate` | 0 | Gjenerimi Prisma, build NestJS, drift-i dhe validimi i strukturës kaluan. Rigjenerimi ruajti SHA-256 të dokumentit. Të 338 rrugët paraprake dhe 18 komponentët paraprakë janë identikë. |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 | Katalogu përputhet dhe verifikohen 368 lidhje. |
| `npm.cmd run prepare:runtime -- <artifact-verified>`, pastaj `npm.cmd ci --omit=dev --offline` brenda artefaktit | 0 | U instaluan 132 paketa runtime. Të 1,308 skedarët e `dist` të artefaktit të ri përputhen bajt për bajt me build-in aktual. |
| `npm.cmd audit --json` dhe `npm.cmd audit --omit=dev --json` | 0 | Zero gjetje në të dy auditimet pas autorizimit të rrjetit. |
| `git diff --check` dhe `git fsck --full --strict --no-dangling` | 0 | Kontrolli Git kaloi. 45 gjurmë SHA-256 nga baza e mbrojtur përputhen, përfshirë 39 migrimet historike dhe dy skedarët mobile. |
| Prisma `migrate deploy` mbi bazën 39, vendosja e migrimit 40, riaplikimi dhe `migrate diff --exit-code` | 0 | Raporti i katalogut nga PostgreSQL 18.0 në loopback regjistron këto katër kalime dhe ruajtjen e të gjithë katalogut paraprak me shtimin e dhjetë projeksioneve runtime. |

Prova e regresionit PostgreSQL brenda sandbox-it doli me kodin 1. `initdb` nuk mundi të krijonte token-in e kufizuar të Windows dhe suita nuk mundi të niste skenarët. Krahasimi i artefaktit të mëparshëm gjeti ndryshime në `radiology-contracts.js` dhe hartën përkatëse të burimit pas ndryshimit të validimit të tekstit. Prova e parë me paketën e rindërtuar u ndërpre pasi mungonte instalimi i varësive runtime. Për regresionin e pranimit, `npm.cmd ci --omit=dev --offline` instaloi varësitë nga lockfile-i i artefaktit. Auditimet u përsëritën me qasje të autorizuar pas refuzimit fillestar të regjistrit nga sandbox-i.

Tri suitat e plota kaluan me 1,351 teste, zero dështime dhe zero anashkalime. Të 38 operacionet Radiology u ushtruan me përgjigje të validuara kundrejt OpenAPI. Liveness ktheu 200 me databazën aktive dhe pas ndaljes së saj. Readiness ktheu përkatësisht 200 dhe 503. Rrugët publike Swagger, OpenAPI dhe prova e kontekstit kthyen 404.

Artefakti runtime ka 7,225 skedarë me SHA-256 të inventarit `efd4d5a4afe70246d759db50cf9ecc8bcedbfdc8910146da342b619237ea3cfa`. Nëninventari `dist` ka 1,308 skedarë me SHA-256 `7699d2e9b441c22a2720b292bd827900d58310f4b1ac25f8dac40031f7c59729`. Inventari përmbledh çdo shteg relativ të renditur me SHA-256 të përmbajtjes përkatëse. Krahasimi i testeve përdor shumësi sipas skedarit, suitës dhe titullit, sepse disa raste të parametrizuara kanë të njëjtin titull. Të 1,343 rastet paraprake gjenden në inventarët e P14.04.

## Skedarët e paketës

- Moduli `backend/src/modules/radiology-management/` me kontrollorët, shërbimet, kontratat dhe hartëzimin e gabimeve.
- Migrimi `backend/prisma/migrations/20261207200000_integrate_radiology_management_contracts/migration.sql` dhe regjistri i migrimeve.
- Regjistrimi në `backend/src/app.module.ts` dhe inventari në `backend/scripts/inspect-transaction-bindings.mjs`.
- Provat në `backend/test/database/radiology.db-spec.ts`, fixture-i PostgreSQL, ndihmësi i runtime-it të kompiluar dhe inventarët ekzistues HTTP e PostgreSQL.
- `docs/architecture/openapi.json`, `database-operation-manifest.json`, `overview.md`, ky dokument dhe `AGENTS.md`.

Gjendja e punës mbetet lokale në `feature/hospitalflow-one-architecture` në `ea0aa30c6617146b0147b90ad844130cd399ea6e`. Staging është bosh. Puna lokale e Equipment, Laboratory dhe mobile është ruajtur.
