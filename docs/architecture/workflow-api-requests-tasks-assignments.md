# P05.01 — API për kërkesat, detyrat dhe caktimet Workflow

**Statusi i paketës — PASS në fushëveprimin lokal të autorizuar.** U verifikuan 19 operacione të reja Workflow në artefaktin e prodhimit dhe u ruajtën tetë kontratat GET pararendëse. Regresioni përfundoi me 980 teste të kaluara, 0 të dështuara dhe 0 të anashkaluara.

## Kërkesat dhe burimet

P05.01 autorizon API-në reale për krijim, lexim, lifecycle, caktim dhe riparaqitje të autorizuar. P02.05 përcakton kontratat e përbashkëta për regjistrim, caktim, pranim, refuzim, histori dhe kontroll transaksional. Dokumentet universitare M1–M3 përshkruajnë rrjedhën historike të pastrimit në aplikacionin mobil. Në materialet lokale të disponueshme u gjetën këto kontrata dhe përshkrime. Katalogu i veçantë i miratuar i identifikuesve Workflow Use Case, User Story dhe Acceptance Criteria nuk u gjet. Matrica WF-API më poshtë përdor identifikuesit teknikë nga P05.01. [Workflow P02.05](shared-workflow.md) · [HARTA](../../HARTA.md) · [MODELI](../../MODELI.md) · [BISEDAT](../../BISEDAT.md)

`WorkflowModule` regjistron kontrolluesit e kërkesave, detyrave dhe caktimeve në `AppModule`. Guard-et kontrollojnë Bearer, profilin aktiv, anëtarësinë e zgjedhur me `X-Hospital-Id` dhe lejet e metodës. `HospitalContextService.execute` dhe `ContextualOperationService` riverifikojnë këto kushte me `hospitalflow_runtime` dhe identitet lokal në transaksion. SQL vendos për kontekstin e burimit dhe për tranzicionin. Projekti i prodhimit përfshin **27 operacione**. Tetë janë kontratat GET pararendëse dhe 19 janë operacione Workflow me prefiksin `/api/v1/hospitals/workflow`. [Siguria e backend-it](backend-security-contracts.md) · [OpenAPI i gjeneruar](openapi.json)

## Operacionet e prodhimit

Rrugët më poshtë janë relative ndaj `/api/v1/hospitals/workflow`. Kodet e ndara me **dhe** kërkohen bashkë. Grupet **ANY** kërkojnë të paktën njërin kod.

| Metoda dhe rruga | Leja e metodës | Autoriteti PostgreSQL | Suksesi |
| --- | --- | --- | --- |
| `POST /requests` | `workflow.request.create` | `create_request` | 201 dhe `Location` |
| `GET /requests` | ANY `workflow.request.read.self`, `workflow.request.read.assigned` | `service_requests` me RLS `read_request` | Faqe |
| `GET /requests/:requestId` | ANY `workflow.request.read.self`, `workflow.request.read.assigned` | `service_requests` me RLS `read_request` | Kërkesa |
| `POST /requests/:requestId/complete` | `workflow.request.complete` | `finish_request(..., false, ...)` | ID-ja e kërkesës |
| `POST /requests/:requestId/cancel` | `workflow.request.cancel` | `finish_request(..., true, ...)` | ID-ja e kërkesës |
| `POST /requests/:requestId/tasks` | `workflow.task.create` | `create_task` | 201 dhe `Location` |
| `GET /requests/:requestId/tasks` | `workflow.task.read.assigned` dhe ANY `workflow.request.read.self`, `workflow.request.read.assigned` | `service_requests` dhe `tasks` nën RLS | Faqe |
| `GET /tasks` | `workflow.task.read.assigned` | `tasks` dhe `task_assignments` me caktimin aktiv të `current_staff` | Inbox i faqosur |
| `GET /tasks/:taskId` | `workflow.task.read.assigned` | `tasks` me RLS `read_task` | Detyra |
| `POST /requests/:requestId/tasks/:taskId/start` | `workflow.task.read.assigned` dhe `workflow.task.execute` | Prindi i saktë nën RLS dhe `advance_task(..., 'START', ...)` | ID-ja e detyrës |
| `POST /tasks/:taskId/submit` | `workflow.task.read.assigned` dhe `workflow.task.execute` | `advance_task(..., 'SUBMIT', ...)` | ID-ja e detyrës |
| `POST /tasks/:taskId/complete` | `workflow.task.read.assigned` dhe `workflow.task.execute` | `advance_task(..., 'COMPLETE', ...)` | ID-ja e detyrës |
| `POST /tasks/:taskId/cancel` | `workflow.task.cancel` | `advance_task(..., 'CANCEL', ...)` | ID-ja e detyrës |
| `POST /tasks/:taskId/assignments` | `workflow.task.assign` | `assign_task(..., false, ...)` | 201 dhe `Location` |
| `POST /tasks/:taskId/reassign` | `workflow.task.reassign` | `assign_task(..., true, ...)` | 201 dhe `Location` |
| `GET /tasks/:taskId/assignments` | `workflow.task.read.assigned` dhe `workflow.task.assign` | `tasks` dhe `task_assignments` nën RLS | Faqe historiku |
| `GET /tasks/:taskId/assignments/:assignmentId` | `workflow.task.read.assigned` dhe `workflow.task.assign` | `task_assignments` nën RLS me `taskId` dhe `assignmentId` | Caktimi |
| `POST /assignments/:assignmentId/accept` | `workflow.task.accept` dhe `workflow.task.read.assigned` | Caktimi aktiv i `current_staff` dhe `respond_assignment(..., true, ...)` | ID-ja e caktimit |
| `POST /assignments/:assignmentId/reject` | `workflow.task.reject` | `respond_assignment(..., false, ...)` | ID-ja e caktimit |

Rutinat janë në `hospitalflow_workflow`. Inventari i lidhjeve i kontrollon nënshkrimet dhe grantet ndaj manifestit, përfshirë leximet e deleguara te politikat RLS. Inventari dallon idempotencën direkte nga ajo që wrapper-i delegon te rutina e brendshme. [Inventari i lidhjeve](../../backend/scripts/inspect-transaction-bindings.mjs) · [Manifesti](database-operation-manifest.json)

## Kërkesat dhe kufijtë e kategorive

`POST /requests` pranon union strikt. `CLEANING` kërkon `roomId` aktiv dhe është kategoria operacionale e përgjithshme e Workflow. `PATIENT_ASSISTANCE` kërkon `patientId` dhe `encounterId`, me `roomId` opsional. Rutinat kontrollojnë lidhjen vetjake të pacientit ose qasjen reale të ekipit të kujdesit, spitalin, statusin e episodit dhe përputhjen me dhomën. `actorId`, `membershipId`, rolet, statusi dhe departamentet e rutimit përjashtohen nga DTO-ja. PostgreSQL krijon kërkesën `OPEN`, me prioritet `NORMAL` dhe version `0`.

Kategoritë `HYGIENE_CLEANING`, `INTERNAL_TRANSPORT`, `EQUIPMENT_MAINTENANCE`, `LABORATORY_ORDER`, `RADIOLOGY_REQUEST`, `PHARMACY_REQUEST` dhe `NUTRITION_REQUEST` ruajnë hyrjet e domeneve të tyre. DTO-ja lejon vetëm dy kodet e përgjithshme. Wrapper-at dhe RLS ruajnë çështjet e menaxhuara nga modulet e specializuara. Kontrolli i databazës për koordinimin klinik ruan parakushtet për rishikim, përgjigje, sqarim, konfirmim, follow-up dhe revokim. Rrjedhat e ambulancës dhe emergjencës ruajnë funksionet e tyre të misionit dhe dorëzimit. [Kufijtë e databazës](backend-database-contracts.md) · [RLS në PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

Përfundimi dhe anulimi përdorin `finish_request` me flag fiks në kontrollues. Përfundimi kërkon punë të detyrueshme të përfunduar dhe zero punë të tjera joterminale. Anulimi kërkon detyra terminale. Kërkesat me verifikime, eskalime ose caktime ende aktive varen nga kufizimet ekzistuese SQL. Versioni i kërkesës është i detyrueshëm për të dy komandat.

## Detyrat dhe caktimet

Krijimi i detyrës kërkon `taskCode` kanonik me 1–32 karaktere dhe versionin aktual të kërkesës. `departmentId` është opsional. `required` ka parazgjedhje true dhe `requiresVerification` false. SQL aplikon edhe minimumin e kategorisë. Për krijim kërkohet kërkesë e hapur në kontekst. Rritet versioni i prindit. `START` lidh në të njëjtën query detyrën me prindin e path-it dhe spitalin. Komandat me vetëm `taskId` përdorin lidhjen e prindit nga rutina autoritative.

Caktimi fillestar lëviz `PENDING` në `ASSIGNED` me ofertë `OFFERED`. Ricaktimi i autorizuar zgjedh staf tjetër të përshtatshëm, mbyll caktimin e mëparshëm `REVOKED` dhe krijon ofertën tjetër në të njëjtin transaksion. `staffId` në trup identifikon punonjësin target. Pranimi dhe refuzimi përdorin identitetin vetjak dhe versionin e detyrës. Pranimi jep `ACCEPTED`. Refuzimi e lë historikun `REJECTED` dhe kthen detyrën në `PENDING`.

`START` lëviz `ACCEPTED` në `IN_PROGRESS` kur paraardhësit e detyrueshëm e lejojnë. `SUBMIT` kalon në `PENDING_VERIFICATION` vetëm kur kërkohet verifikim dhe janë përmbushur parakushtet. `COMPLETE` kërkon `VERIFIED` ose `IN_PROGRESS` kur verifikimi është i panevojshëm, me varësi të plotësuara dhe pa eskalim të hapur. Caktimi kalon `FINISHED`. `CANCEL` përdor rregullat e anulimit të detyrës, mbyll caktimin aktiv dhe regjistron verifikimin në pritje `VOIDED` kur lejohet. Vendimet e verifikimit, varësitë dhe eskalimet mbeten rrjedha të paketës pasuese. [Gjendjet Workflow](shared-workflow.md#lifecycle-dhe-tranzicionet)

## Leximi, faqosja dhe përgjigjet

Leximet ekzekutojnë `SELECT` të parametrizuar me tenant dhe projeksion të shprehur në tabelat me grant SELECT dhe RLS. `scope=mine` filtron anëtarësinë e origjinës së kërkesës. `scope=accessible` është parazgjedhja dhe përfshin vetëm rezultatet që lejon RLS. `status` është filtër i deklaruar për kërkesat dhe detyrat. Historiku i caktimit kërkon lejet e menaxhimit dhe shikueshmërinë e detyrës. Inbox-i i stafit filtron caktimet aktive të vetat dhe kthen `ownAssignmentId`. Projeksionet e kërkesave shmangin identifikuesit e pacientit dhe episodit.

Çdo listë përdor `limit` nga 1 deri në 100, parazgjedhje 20, dhe `LIMIT limit+1` në PostgreSQL. Renditja është `created_at DESC, id DESC` dhe cursor-i lidhet me koleksionin, spitalin, aktorin, anëtarësinë, filtrat dhe prindin kur aplikohet. Koha serializohet në UTC me milisekonda në PostgreSQL para nënshkrimit të cursor-it. Query pasuese përdor pozicionin origjinal dhe autorizimin aktual. Faqja finale jep `hasMore=false` dhe `nextCursor=null`. [Faqosja ekzistuese](api-response-pagination-contracts.md) · [Kodi i leximeve](../../backend/src/modules/workflow/workflow-reads.service.ts)

Përgjigjet përdorin `data` dhe `meta.requestId`. Krijimet kthejnë `201` me `Location` të burimit dhe komanda e lifecycle-it kthen identifikuesin. `X-Request-Id` dhe `Cache-Control: no-store` zbatohen në kufirin ekzistues. Burimi i padukshëm jep `404 RESOURCE_NOT_FOUND`. Leja e munguar jep `403`. Konflikti i versionit jep `409 EXPECTED_VERSION_CONFLICT`, konflikti i çelësit `409 IDEMPOTENCY_CONFLICT` dhe kufiri i lifecycle-it `409 BUSINESS_STATE_CONFLICT`. Mesazhet e databazës për klasifikim mbeten brenda shërbimit.

## Idempotenca, versioni dhe auditimi

Të gjitha POST-et kërkojnë `Idempotency-Key` UUID jozero me 36 karaktere, të vetëm dhe të normalizuar. PostgreSQL ruan çelësin në scope-in `(hospital_id, actor_auth_user_id, operation, key)` dhe fingerprint-in semantik. Krijimi i kërkesës përdor `create_request` dhe krijimi i detyrës `create_task`. Variantet e finish, assign, respond dhe advance ndajnë operacionin native të rutinës përkatëse. Veprimi i fiksuar merr pjesë në fingerprint. Riparaqitja e autorizuar kthen ID-në e mbajtur me korrelacionin e kërkesës aktuale. Caktimi kontrollohet para pranimit dhe sërish pasi rutina ka marrë kyçin e prindit. Refuzimi i suksesshëm mund të riparaqitet nga i njëjti punonjës i autorizuar pas kalimit të caktimit në `REJECTED`. [Kontrata transaksionale](transactional-domain-services.md) · [Kyçjet dhe izolimi PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html)

`version` është integer nga 0 deri në 2,147,483,647. Ai i përket prindit për krijim detyre dhe mbyllje kërkese, ndërsa komandat e detyrës dhe të caktimit përdorin versionin e detyrës. Vetëm `START` përdor politikën e konfirmuar të abortit teknik, deri në dy tentativa në 6,500 ms, me pritje 25 ms dhe minimum 150 ms buxhet për tentativën e dytë. `503 TRANSACTION_OUTCOME_UNKNOWN` ruan rezultatin e pakonfirmuar për klientin. Sjellja e riparaqitjes varet nga rutina, parametrat origjinalë dhe autorizimi aktual.

Trigger-at Workflow ruajnë aktorin, spitalin, kërkesën dhe burimin. Outbox-i përdor UUID-në e njëjtë për ngjarjen semantike. Rollback-u anulon gjendjen dhe efektet. Riparaqitja e autorizuar përdor ID-në e mbajtur. [Audit dhe outbox](shared-workflow.md#lejet-rls-dhe-auditimi)

## Kufijtë dhe varësitë për P05.02

- Katalogu dinamik i kategorive ka RLS dhe `hospitalflow_runtime` merr `42501` kur kërkon `SELECT` mbi `request_categories`. Manifesti konfirmon mungesën e grantit dhe të një rutine runtime për katalogun. Skema e krijimit dokumenton dy kodet e mbështetura. Një katalog i ardhshëm do të kërkonte një rutinë të kufizuar leximi për kategoritë e përgjithshme aktive, me autorizim të shprehur dhe pa grant direkt mbi tabelën.
- Rutinat ekzistuese e mbyllin caktimin përmes refuzimit, ricaktimit, anulimit të detyrës ose përfundimit. Një veprim i pavarur për tërheqje ose rihapje kërkon kontratë të miratuar. Prioriteti fillestar vjen nga SQL. Kërkesat dhe listat përdorin kontekstin aktual për çdo faqe.
- P05.02 merr tranzicionin `SUBMIT`, mbrojtjen ekzistuese nga varësitë dhe eskalimet, kontratat e versionit e të auditit dhe inventarin HTTP. Për hapat pasues nevojiten kriteret e miratuara për vendimin e pavarur të verifikimit, lidhjen e varësive, hapjen dhe zgjidhjen e eskalimit, projektimin e tyre dhe provat e integruara. Rutinat burimore për t’u verifikuar janë `verify_task`, `add_dependency`, `escalate_task` dhe `resolve_escalation`. [Workflow P02.05](shared-workflow.md) · [Checklist-a e integrimit](domain-api-implementation-guide.md)
- Evidenca përdor PostgreSQL 18 në loopback dhe identitete sintetike. Integrimet me provider real, përdorimi klinik dhe publikimi i outbox-it kanë scope dhe validim të veçantë.

## Raporti përfundimtar i validimit

Krahasimi i inventarëve kontrolloi emrin, grupin, skedarin dhe numrin e rasteve të përsëritura në JSON të Vitest. Çdo rast pararendës u gjet në regresionin final. Brenda skenarëve ekzistues u shtua edhe një kontroll i API-së së prodhimit kundrejt një kërkese të menaxhuar nga Hygiene.

| Suita | Pararendëse | Të reja | Kaluar | Dështuar | Anashkaluar | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 213 | 4 | 217 | 0 | 0 | 19 |
| HTTP E2E | 176 | 6 | 182 | 0 | 0 | 12 |
| PostgreSQL 18 | 575 | 6 | 581 | 0 | 0 | 22 |
| **Gjithsej** | **964** | **16** | **980** | **0** | **0** | **53** |

### OpenAPI dhe artefakti

Inventari u rrit nga **8 në 27 operacione**. GET-et pararendëse janë `/`, `/health`, `/health/ready`, `/auth/me`, `/identity/profile`, `/identity/hospitals`, `/hospitals/context` dhe `/hospitals/permissions`. Krahasimi konfirmoi përputhjen e dokumentimit të tyre dhe komponentëve të ripërdorshëm me P04. OpenAPI 3.1.2 ka **24 path-e**, **7 GET Workflow** dhe **12 POST Workflow**. SHA-256 i artefaktit është `bc205867b8c72d3c316b68b079502148a110a8044c61e6d65c42f9f73a956cc2`.

`dist/main.js` u nis në `NODE_ENV=production` me principal runtime, PostgreSQL 18 në loopback dhe një provider sintetik HTTPS. Çdo operacion Workflow dha përgjigjen e suksesit dhe kaloi skemën, header-at e sigurisë dhe korrelacionin. Provat negative kontrolluan 401 pa Bearer, 403 sipas rolit dhe spitalit, 400 për kategori ose çelës të pavlefshëm, 404 për prindin e gabuar dhe pranimin pas ricaktimit, si dhe 409 për versionin ose verifikimin e papërfunduar. Pas ndalimit të PostgreSQL, `/health` dha 200 dhe `/health/ready` dha 503. Rrugët e provave, Swagger, dokumentimi HTTP dhe proceset teknike kthyen 404.

| Operacioni Workflow në artefakt | Statuset e validuara |
| --- | --- |
| `POST /requests` | 201, 400, 401, 403 |
| `GET /requests` | 200 |
| `GET /requests/{requestId}` | 200, 404 |
| `POST /requests/{requestId}/tasks` | 201, 409 |
| `GET /requests/{requestId}/tasks` | 200 |
| `GET /tasks/{taskId}` | 200 |
| `POST /tasks/{taskId}/assignments` | 201 |
| `GET /tasks` | 200 |
| `POST /assignments/{assignmentId}/accept` | 200, 404 |
| `POST /assignments/{assignmentId}/reject` | 200 |
| `POST /tasks/{taskId}/reassign` | 201 |
| `GET /tasks/{taskId}/assignments` | 200 |
| `GET /tasks/{taskId}/assignments/{assignmentId}` | 200 |
| `POST /requests/{requestId}/tasks/{taskId}/start` | 200, 404 |
| `POST /tasks/{taskId}/complete` | 200, 409 |
| `POST /requests/{requestId}/complete` | 200 |
| `POST /tasks/{taskId}/submit` | 200 |
| `POST /tasks/{taskId}/cancel` | 200 |
| `POST /requests/{requestId}/cancel` | 200 |

### Databaza dhe varësitë

Katalogu i instaluar konfirmoi **17 skema, 245 tabela me RLS, 261 politika, 23 role IAM, 338 leje, 776 lidhje rol–leje, 408 rutina runtime, 5 identity sync dhe 9 worker**. U verifikuan 632 foreign keys, 3,146 kufizime dhe 845 indekse. Provat ruajtën izolimin e tenant-it, ndarjen e principalëve, grantet e kufizuara, kontekstin e vetëqasjes së pacientit dhe mbrojtjen nga DML direkt. Inventari i lidhjeve verifikoi 13 binding-e, duke përfshirë bazën P04, dhe katër tabela Workflow.

Vendosja e pastër aplikoi **21 migrime**, përsëritja raportoi zero migrime në pritje dhe Prisma diff ishte bosh. SHA-256 për të 21 migrimet përputhet me regjistrin. Migrimi i fundit mbetet `20261205100000_integrate_patient_self_access_context` me SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. Hash-et e skemës Prisma dhe hyrjes mobile përputhen me bazën. [Regjistri i migrimeve](database-integration.md)

Prisma CLI, Client dhe Adapter PG janë në 7.10.1, Zod në 4.6.7. Manifesti npm dhe lockfile-i kanë hash-et e mëparshme. U verifikuan të njëjtat 132 versione dhe hash-e integriteti runtime. Të dy auditimet raportuan **0 → 0 gjetje**.

### Komandat dhe kodet e daljes

`<prova>` dhe `<runtime>` tregojnë direktoritë e izoluara të verifikimit. Komandat e backend-it u nisën nga `backend/`. Suita PostgreSQL përdori `POSTGRES_BIN=C:/Program Files/PostgreSQL/18/bin`.

| Komanda | Dalja | Prova |
| --- | ---: | --- |
| `npm.cmd run openapi:generate` | 0 | Hook-u ekzekutoi `npm run build`, Prisma generate dhe `nest build`. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | Backend TypeScript. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | Mobile TypeScript. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 217 raste. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 182 raste. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 581 raste në 504.05 sekonda. |
| `node <prova>/compare-inventory.mjs` | 0 | U gjetën të 964 rastet pararendëse. |
| `npm.cmd run openapi:validate` | 0 | Strukturë, skema dhe referenca të vlefshme. |
| `node scripts/openapi.mjs check` | 0 | Grafi i nisjes, DTO-të, autorizimi dhe dokumentimi përputhen. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu IAM përputhet. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | Binding-et, grantet dhe RLS u verifikuan. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma e vlefshme. |
| `Get-FileHash -Algorithm SHA256` dhe krahasimi nga rrënja | 0 | 21/21 migrime, skema Prisma, varësitë dhe hyrja mobile. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakti i kompiluar dhe lockfile-i. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa runtime. |
| `node <runtime>/smoke.mjs` | 0 | TLS sintetik, 27 operacione reale dhe kufijtë e artefaktit. |
| `initdb`, `pg_ctl start`, `psql` dhe `pg_ctl stop` brenda smoke | 0 | Instanca e izoluar dhe principalët. |
| `prisma migrate deploy` në bazën e pastër dhe përsëritja | 0 / 0 | 21 migrime, zero në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Diff bosh. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje runtime. |
| `git diff --check` dhe `git status --short --branch` nga rrënja | 0 / 0 | Dega `feature/hospitalflow-one-architecture` dhe 36 hyrjet pararendëse u ruajtën. |

### Dështimet e vëzhguara dhe korrigjimet

Prova e fokusuar PostgreSQL përfundoi fillimisht me kod 1. Dy raste treguan se faqja pasuese përsëriste rreshtin e parë në listën e kërkesave dhe historikun e caktimeve. Timestamp-i i marrë përmes konvertimit lokal të driver-it nuk jepte kufirin e saktë UTC. SQL tani e formaton `timestamptz(3)` në UTC para projeksionit dhe nënshkrimit të cursor-it. Testi krahason timestamp-in me databazën. Të dy rastet kaluan në suitën finale pa ndryshuar pritjet e faqosjes.

Provat negative të identity sync prodhuan kodin 1 për burim të paautorizuar dhe kodin 2 për event të vjetruar ose profil të bllokuar. Smoke përfundoi me kod 0. `git diff --check` raportoi njoftime LF/CRLF për `AGENTS.md` dhe për hyrjen mobile me hash të pandryshuar. Statusi i shkurtër tregoi 10 skedarë të modifikuar dhe 27 hyrje të paversionuara.

### Matrica WF-API-01–WF-API-20

| Kriteri | Fusha | Statusi | Evidenca |
| --- | --- | --- | --- |
| WF-API-01 | Moduli i prodhimit | PASS | `WorkflowModule` në `AppModule`. U verifikuan 19 operacione të reja dhe 8 kontrata pararendëse në artefakt. |
| WF-API-02 | Krijimi i autorizuar | PASS | `create_request` për `CLEANING` dhe `PATIENT_ASSISTANCE`. HTTP dhe PostgreSQL provuan kontekstin e dhomës, lidhjen vetjake dhe kontekstin e kujdesit. |
| WF-API-03 | Detajet dhe lista | PASS | RLS lejon origjinën, menaxhimin dhe caktimin sipas kontekstit. U provuan kërkesa e huaj, lista vetjake, cursor-i dhe tenant-i tjetër. |
| WF-API-04 | Lifecycle-i i kërkesës | PASS | `finish_request` me veprime fikse. Provat përfunduan kërkesën e gatshme dhe anuluan vetëm pas terminalizimit të punës. |
| WF-API-05 | Krijimi i detyrës | PASS | `create_task` me version të prindit dhe kod strikt. U provuan tenant-i i gabuar, kodi i dyfishtë dhe riparaqitja. |
| WF-API-06 | Leximi i detyrës dhe inbox-i | PASS | Projeksionet nën RLS provuan detajet, prindin e autorizuar dhe caktimin aktiv vetjak. |
| WF-API-07 | Oferta për punonjësin | PASS | `assign_task` pranoi punonjës të përshtatshëm dhe refuzoi të papërshtatshmin. Dy oferta konkurruese dhanë 201 dhe 409. |
| WF-API-08 | Pranimi dhe refuzimi | PASS | `respond_assignment` me veprime fikse. Pronari i ofertës pranoi ose refuzoi. Një punonjës tjetër mori 404. |
| WF-API-09 | Integriteti i caktimit | PASS | Ricaktimi ruajti historikun `REVOKED`. Refuzimi ruajti `REJECTED`. Caktimi i përfunduar u mbyll në SQL. |
| WF-API-10 | Ekzekutimi i detyrës | PASS | `START`, `SUBMIT`, `COMPLETE` dhe `CANCEL` u provuan në artefakt dhe PostgreSQL. Detyra me verifikim të papërfunduar u bllokua. |
| WF-API-11 | Lidhjet e sakta | PASS | Fillimi me prind të gabuar dhe leximi i caktimit nën detyrë tjetër dhanë 404. Scope-i i tenant-it mbeti i detyrueshëm. |
| WF-API-12 | Kufijtë e domeneve | PASS | Kodet e specializuara u refuzuan në DTO. Prova Hygiene verifikoi 404 nga API-ja e prodhimit dhe ruajtjen e gjendjes. Regresionet e domeneve ushtruan wrapper-at SQL, RLS dhe trigger-at. |
| WF-API-13 | Idempotenca native | PASS | POST-et kërkojnë çelës UUID. Provat përfshinë krijimin konkurrues identik, konfliktin e payload-it, riparaqitjen e refuzimit dhe revokimin e pranimit. |
| WF-API-14 | Versionet dhe konkurrenca | PASS | Versioni kontrollohet në SQL për prindin ose detyrën. Konfliktet dhanë 409 dhe `START` ruajti kufijtë e riprovimit. |
| WF-API-15 | Audit dhe outbox | PASS | Krijimi konkurrues ruajti një çelës dhe një ngjarje semantike me UUID të përbashkët. Dështimet kthyen gjendjen dhe efektet prapa. |
| WF-API-16 | Autentikimi dhe autorizimi | PASS | Bearer sintetik, profili aktiv, anëtarësia, RBAC, konteksti i burimit, RLS dhe principalët u verifikuan në regresion dhe artefakt. |
| WF-API-17 | Faqosja dhe projeksioni | PASS | U provuan kufijtë, cursor-i i nënshkruar, vazhdimi i kërkesave dhe historikut dhe përputhja e timestamp-eve me UTC të databazës. |
| WF-API-18 | OpenAPI i prodhimit | PASS | 27 operacione të gjeneruara. Validimi dhe drift-i kaluan. Përgjigjet reale u verifikuan kundrejt OpenAPI. |
| WF-API-19 | Regresioni dhe artefakti | PASS | Unit, HTTP dhe PostgreSQL përfunduan. Deploy i pastër, përsëritja, diff, auditimet dhe smoke u verifikuan. |
| WF-API-20 | Dorëzimi për P05.02 | PASS | Kontratat, kufijtë, provat dhe parakushtet për verifikim, varësi, eskalime dhe integrimin e plotë u dokumentuan. |

### Skedarët

**13 të krijuar**

- `backend/src/modules/contextual-access/workflow-errors.ts`
- `backend/src/modules/workflow/workflow-assignments.controller.ts`
- `backend/src/modules/workflow/workflow-assignments.service.ts`
- `backend/src/modules/workflow/workflow-contracts.ts`
- `backend/src/modules/workflow/workflow-contracts.spec.ts`
- `backend/src/modules/workflow/workflow-reads.service.ts`
- `backend/src/modules/workflow/workflow-requests.controller.ts`
- `backend/src/modules/workflow/workflow-requests.service.ts`
- `backend/src/modules/workflow/workflow-tasks.controller.ts`
- `backend/src/modules/workflow/workflow.module.ts`
- `backend/test/workflow-api.e2e-spec.ts`
- `backend/test/support/workflow-http.ts`
- `docs/architecture/workflow-api-requests-tasks-assignments.md`

**14 të modifikuar**

- `AGENTS.md`
- `docs/architecture/overview.md`
- `docs/architecture/openapi.json`
- `backend/src/app.module.ts`
- `backend/src/http/openapi-document.ts`
- `backend/src/modules/contextual-access/contextual-access.module.ts`
- `backend/src/modules/contextual-access/contextual-operation.service.ts`
- `backend/src/modules/contextual-access/workflow-context.service.ts`
- `backend/scripts/inspect-transaction-bindings.mjs`
- `backend/test/api-architecture.e2e-spec.ts`
- `backend/test/openapi.e2e-spec.ts`
- `backend/test/security-routes.e2e-spec.ts`
- `backend/test/database/workflow.db-spec.ts`
- `backend/test/database/cleaning.db-spec.ts`
