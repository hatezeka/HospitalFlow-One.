# P10 — API-ja e menaxhimit të pastrimit dhe higjienës

**Statusi lokal i pranimit inxhinierik** — PASS. Të 20 kriteret CLN-API janë verifikuar.

## Kërkesat dhe burimet

P10 përdor katalogun inxhinierik CLN-API-01–CLN-API-20 dhe kriteret CL-01–CL-12 nga P02.10.01. `HARTA.md`, `MODELI.md` dhe `BISEDAT.md` japin rrjedhën origjinale të MVP-së për krijimin dhe leximin e kërkesës së dhomës. Bisedat përfaqësojnë skenarë të simuluar. Kërkimi në repository dhe materialet e bashkëngjitura nuk gjeti katalog tjetër të Use Case ose User Story me identifikues origjinalë. [P02.10.01](cleaning-and-hygiene.md) · [Harta](../../HARTA.md) · [Modeli](../../MODELI.md) · [Skenarët](../../BISEDAT.md)

Hygiene zotëron kategorinë, vendndodhjen, checklistën, përpjekjen dhe dëshminë. Shared Workflow zotëron kërkesën, detyrën, caktimin, vendimin dhe auditin. Organization jep dhomën dhe departamentin. Care provon identitetin, anëtarësinë në ekip dhe vendosjen. [Baza e Hygiene](cleaning-and-hygiene.md) · [Workflow](shared-workflow-backend-acceptance.md) · [Kufiri i MVP-së](cleaning-compatibility.md)

| Kriteri i P02.10.01 | Gjurmueshmëria P10 |
| --- | --- |
| CL-01 — Krijimi i kërkesës | CLN-API-02, CLN-API-03, CLN-API-04 |
| CL-02 — Radha e punëve | CLN-API-05, CLN-API-11 |
| CL-03 — Caktimi i pastruesit | CLN-API-06 |
| CL-04 — Pranimi i detyrës | CLN-API-06 |
| CL-05 — Fillimi | CLN-API-09 |
| CL-06 — Prioriteti | CLN-API-19 dhe `POST /tasks/{taskId}/priority` |
| CL-07 — Checklista | CLN-API-07, CLN-API-08 |
| CL-08 — Dorëzimi | CLN-API-10 |
| CL-09 — Verifikimi | CLN-API-11, CLN-API-12, CLN-API-13 |
| CL-10 — Ripunimi | CLN-API-14 |
| CL-11 — Oraret | CLN-API-15, CLN-API-16 |
| CL-12 — Historiku | CLN-API-17, CLN-API-18 |

## Inventari HTTP dhe SQL

Këto janë 35 operacionet nën `/api/v1/hospitals/cleaning`. Emrat SQL në tabelë i përkasin `hospitalflow_cleaning`. Çdo komandë kërkon `Idempotency-Key` dhe kthen `200` me ID-në e efektit të regjistruar nga rutina native. Leximet përdorin `Cache-Control: no-store` dhe `X-Request-Id`. [OpenAPI 3.1.2](openapi.json)

| Operacioni relativ | SQL autoritative | Lejet efektive |
| --- | --- | --- |
| `GET /requests` | `read_management_requests` | `cleaning.request.read.self` |
| `GET /requests/{requestId}` | `read_management_requests` | `cleaning.request.read.self` |
| `GET /requests/{requestId}/history` | `read_management_history` | `cleaning.audit.read` |
| `GET /workers/me` | `read_management_staff` | `cleaning.task.read.assigned` |
| `GET /departments/{departmentId}/workers` | `read_management_staff` | `cleaning.task.assign` |
| `GET /departments/{departmentId}/locations` | `read_management_catalog` | `cleaning.request.create.operational` |
| `GET /departments/{departmentId}/categories` | `read_management_catalog` | `cleaning.request.create.operational` |
| `GET /departments/{departmentId}/tasks` | `read_management_tasks` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`, sipas perspektivës |
| `GET /departments/{departmentId}/inspections` | `read_management_tasks` | `cleaning.task.read.department` dhe `cleaning.task.verify` |
| `GET /tasks/{taskId}` | `read_management_tasks` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`, sipas perspektivës |
| `GET /tasks/{taskId}/checklist` | `read_management_checklist` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`, sipas perspektivës |
| `GET /tasks/{taskId}/attempts` | `read_management_attempts` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`, sipas perspektivës |
| `GET /tasks/{taskId}/assignments` | `read_management_assignments` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`, sipas perspektivës |
| `GET /departments/{departmentId}/schedules` | `read_management_schedules` | `cleaning.schedule.manage` |
| `GET /schedules/{scheduleId}` | `read_management_schedules` | `cleaning.schedule.manage` |
| `GET /schedules/{scheduleId}/revisions` | `read_management_schedules` | `cleaning.schedule.manage` |
| `GET /schedules/{scheduleId}/occurrences` | `read_management_occurrences` | `cleaning.schedule.manage` |
| `GET /checklists` | `read_management_checklist_catalog` | `cleaning.checklist.manage` |
| `GET /checklists/{templateId}/revisions` | `read_management_checklist_catalog` | `cleaning.checklist.manage` |
| `POST /requests/self` | `create_encounter_request` → `create_request(PATIENT)` | `cleaning.request.create.self` |
| `POST /requests/assisted` | `create_encounter_request` → `create_request(ASSISTED)` | `cleaning.request.create.assisted` dhe `encounter.read.assigned` |
| `POST /requests/operational` | `create_request(OPERATIONAL)` | `cleaning.request.create.operational` |
| `POST /tasks/{taskId}/assignments` | `assign_task` | `cleaning.task.assign` |
| `POST /assignments/{assignmentId}/respond` | `respond_assignment` | `cleaning.task.accept` |
| `POST /tasks/{taskId}/start` | `start_task` | `cleaning.task.execute` |
| `POST /tasks/{taskId}/attempts/{attemptId}/items/{itemId}` | `record_check` | `cleaning.checklist.record` |
| `POST /tasks/{taskId}/submit` | `submit_completion` | `cleaning.task.completion.submit` |
| `POST /tasks/{taskId}/inspection` | `verify_completion` | `cleaning.task.verify` |
| `POST /requests/{requestId}/finish` | `finish_request` | `cleaning.task.assign` |
| `POST /checklists` | `configure_checklist` | `cleaning.checklist.manage` |
| `POST /checklists/{templateId}/revisions` | `publish_checklist` | `cleaning.checklist.manage` |
| `POST /schedules` | `save_schedule` | `cleaning.schedule.manage` |
| `POST /schedules/{scheduleId}` | `save_schedule` | `cleaning.schedule.manage` |
| `POST /schedules/{scheduleId}/occurrences` | `generate_scheduled` | `cleaning.schedule.manage` |
| `POST /tasks/{taskId}/priority` | `set_priority` | `cleaning.priority.manage`, `workflow.request.priority.manage` dhe `workflow.task.priority.manage` |

## Kërkesa, caktimi dhe ekzekutimi

Pacienti dhe infermieri dërgojnë vetëm `encounterId`. Wrapper-i verifikon burimin, gjen vendosjen aktive dhe ia delegon kërkesën native me kategorinë `ROOM_CLEANING`. `create_request` kyç dhe riverifikon kontekstin përpara krijimit ose riprovës. Pacienti vjen nga lidhja e vet e verifikuar. Infermierit i duhen leja, departamenti aktiv dhe marrëdhënia me episodin e deklaruar. Kërkesa operative përdor vendndodhjen dhe kategorinë e konfiguruar. SQL verifikon spitalin, topologjinë aktive, llojin e zonës dhe checklistën e publikuar.

Procedura krijon një kërkesë `HYGIENE_CLEANING`, një detyrë `CLEANING_WORK` dhe lidhjen Hygiene në të njëjtin transaksion. Prioriteti fillestar ruan vlerën native `NORMAL`. Mbikëqyrësi mund ta ndryshojë prioritetin operacional me versionin e pritshëm të kërkesës dhe detyrës. Të dy shkrimet dalin nga `set_priority` dhe kryhen bashkë. Kontrata e ligjshme gjenerike Workflow `CLEANING` vazhdon për thirrësit ekzistues. Mbrojtja e Workflow refuzon komandat gjenerike mbi kërkesën e specializuar Hygiene.

Mbikëqyrësi cakton një punëtor aktiv dhe të pranueshëm në departament. `replaceActive` deklaron ricaktimin. `respond_assignment` trajton pranimin ose refuzimin nga punëtori i ofertës. Detyra ruan historinë e përgjegjësisë. Leximi për punëtorin kufizohet te caktimi aktual. Mbikëqyrësi me departament aktiv mund të lexojë historinë e detyrës. Profili operacional përmban kodin e stafit dhe departamentin. Radha paraqet statusin, dhomën, prioritetin dhe identifikuesit operacionalë.

## Checklista, inspektimi dhe ripunimi

Detyra mbështetet në revizionin e lidhur gjatë krijimit. Administratori me `cleaning.checklist.manage` krijon shabllonin dhe publikon revizione me 1–64 hapa, kode unike dhe të paktën një hap të detyrueshëm. Publikimi ruan revizionet e mëparshme. API-ja kthen revizionin, përpjekjen, rendin, hapat dhe rezultatet e autorizuara.

Punëtori nis një përpjekje nga caktimi i pranuar dhe regjistron një rezultat të pandryshueshëm për çdo pikë. Një pikë e detyrueshme pranon `PASS` ose `FAILED`. Dorëzimi kërkon rezultat për të gjitha pikat e detyrueshme dhe kalon në `PENDING_VERIFICATION`. Inspektimi kërkon mbikëqyrës tjetër nga dorëzuesi. Aprovimi kërkon `PASS` në çdo pikë të detyrueshme. Refuzimi me arsye të strukturuar ruan vendimin dhe hap një përpjekje korrigjuese mbi të njëjtin revizion. Përpjekja e re kërkon dëshmi të re dhe inspektim të pavarur. Mbyllja pozitive nga mbikëqyrësi kërkon `VERIFIED`. Anulimi përdor kontratën native me të dy versionet.

## Oraret dhe gjenerimi

Konfigurimi ditor përdor `weekday: null`. Orari javor përdor ditë ISO 1–7. Gjenerimi kërkon një datë lokale të vlefshme, revizionin e pritshëm dhe lejen aktuale në departament. Çdo ndryshim, aktivizim ose tërheqje ruan revizion historik me orën lokale dhe zonën e spitalit. Ndryshimi i kategorisë ose vendndodhjes kërkon orar të ri.

SQL mbron unikalitetin spital–orar–datë lokale edhe me çelësa të ndryshëm idempotence. Çdo thirrje gjeneron deri në një rast. Dita e gabuar, ora që mungon gjatë kalimit DST dhe revizioni joaktiv refuzohen. Në orën e përsëritur përdoret interpretimi ekzistues PostgreSQL. Ora absolute e rastit kthehet në UTC. Gjenerimi bëhet nga kërkesa e autorizuar HTTP.

## Privatësia dhe integriteti ndërmjet domeneve

Perspektiva `patient` shfaq progresin minimal përmes lidhjes së verifikuar. Perspektiva `originator` përdor anëtarësinë që e ngriti kërkesën dhe kontekstin aktual të stafit. Perspektivat `worker` dhe `supervisor` verifikohen veçmas brenda transaksionit. Radhët dhe historiku përmbajnë vetëm fushat e projektuara. Identitetet e pacientëve, kontaktet, të dhënat klinike, përshkrimet private dhe identitetet e autentikimit mbeten në burimet e tyre të mbrojtura.

Cursor-i lidh koleksionin, spitalin, subjektin, anëtarësinë, rendin dhe filtrat. SQL kërkon autorizim aktual në çdo faqe dhe kufizon rezultatin deri në 100 rreshta plus një për faqen pasuese. Renditja përdor kohën dhe ID-në, ose ID-në për katalogun. Për detajet e punëtorit, kyçi i caktimit mbron kontrollin gjatë ricaktimit. Koha absolute serializohet UTC. Komandat përdorin `ContextualOperationService.mutate` me politikën `none` për riprovat automatike. Native Workflow administron idempotencën, auditin dhe outbox-in në të njëjtin transaksion.

Prova HTTP krahasoi okupimin e shtratit, vendosjen Care, rezervimin aktiv të urgjencës, gjendjen e mirëmbajtjes së pajisjes dhe automjetit, si dhe regjistrimet e transportit përpara dhe pas mbylljes. Prova përfshiu pastrimin e dhomës me rezervim aktiv të urgjencës. Dëshmia e higjienës ruan kuptimin e vet dhe rutinat autoritative ndërmjet domeneve mbeten në fuqi. [Kontratat e ndërveprimit](cleaning-compatibility.md)

## Migrimi dhe kufijtë

Me migrimin 27, nëntë nga dhjetë provat e qasjes direkte të runtime-it dhanë `42501`. Leximi i lejuar i caktimeve u kthye bosh nën RLS edhe me një caktim Hygiene të populluar. Hyrjet native ekzistuese kanë projeksione pa cursor ose kërkojnë ID të brendshme të vendndodhjes. Migrimi i vetëm 28 shton një wrapper për kërkesën nga episodi, 11 lexime të kufizuara dhe dy ndihmëse private. Rutinat e ekspozuara përdorin `SECURITY DEFINER` me `search_path` të fiksuar dhe `EXECUTE` të kufizuar për runtime. Skema, tabelat, privilegjet direkte, RLS, IAM dhe ndarja e principalëve ruhen. [Migrimi 28](../../backend/prisma/migrations/20261206103000_integrate_cleaning_management_contracts/migration.sql)

Evidenca e prodhuar vlen për rrjedhat teknike të provuara me PostgreSQL të izoluar dhe identitete sintetike. Konfigurimi institucional i procedurave të higjienës, dezinfektimi i specializuar, orkestrimi automatik i orareve dhe integrimi i MVP-së mbeten punë të veçanta. Administrimi i kategorive, topologjisë dhe eskalimeve mbetet te kontratat native ekzistuese. P10 ruan `public.kerkesat_pastrimit` dhe aplikacionin mobile.

## Dorëzimi për P11.01

P11.01 mund të ripërdorë kontekstin e besuar, Shared Workflow, caktimin aktual, vendimin e pavarur, auditin dhe outbox-in. Pastrimi i automjetit kërkon lidhje të autorizuar me njësinë, përgjegjësitë e ekuipazhit ose personelit, dhe dëshminë për objektin përkatës. Kontrata P10 për zonat e Org shërben për dhomën dhe zonën. Gatishmëria e ambulancës vazhdon te inspektimi, rikuperimi dhe kontrollet autoritative të Ambulance. [Baza e Ambulance](ambulance-management.md) · [Kufijtë ndërmjet domeneve](cleaning-compatibility.md)

## Matrica e pranimit inxhinierik

Identifikuesit në tabelë i përkasin specifikimit inxhinierik P10. Identifikuesit Use Case dhe User Story vijnë nga burimet e produktit kur janë të disponueshme.

| Kriteri origjinal | Implementimi | HTTP | SQL | Lejet | Konteksti | Prova pozitive | Prova negative | Garancitë | Statusi | Kufizimet |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLN-API-01 — Production Cleaning and Hygiene Management module. | [Moduli](../../backend/src/modules/cleaning-management/cleaning-management.module.ts) dhe [AppModule](../../backend/src/app.module.ts) | 35 operacione nën `/api/v1/hospitals/cleaning` | Kontratat `hospitalflow_cleaning` të [inventarit](#inventari-http-dhe-sql) | Lejet efektive të secilës metodë. | Identitet, spital dhe marrëdhënie aktive sipas burimit. | Regjistrimi i 35 operacioneve dhe prova nga artefakti. [HTTP](../../backend/test/cleaning-management.e2e-spec.ts#L97) · [Artefakti](../../backend/test/database/cleaning-management.db-spec.ts#L1297) | Rrugët e testimit dhe dokumentimi publik kthejnë 404. [Prova](../../backend/test/database/cleaning-management.db-spec.ts#L1297) | Guard-e të përbashkëta, principal runtime i kufizuar dhe kontrata e përgjigjeve. | PASS | Validim lokal me shërbime sintetike. |
| CLN-API-02 — Verified patient cleaning-request creation. | [`createPatientRequest`](../../backend/src/modules/cleaning-management/cleaning-commands.service.ts) | `POST /requests/self` | `create_encounter_request(PATIENT)` → `create_request` | `cleaning.request.create.self`. | Lidhje vetjake aktive dhe e verifikuar, episod aktiv, dhoma dhe kategoria nga konteksti. | Pacienti krijon kërkesë Hygiene dhe merr progresin vetjak. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Dhomë e injektuar 400, episodi i pacientit tjetër dhe lidhja e revokuar 404. [HTTP](../../backend/test/cleaning-management.e2e-spec.ts#L132) · [Skenari E](../../backend/test/database/cleaning-management.db-spec.ts#L1055) | Rutinat native kyçin dhe kontrollojnë identitetin dhe vendosjen para krijimit ose riprovës. | PASS | Vetëshërbimi përdor kategorinë native të pastrimit të dhomës. |
| CLN-API-03 — Authorized nurse-assisted and operational cleaning requests. | [Komandat e kërkesave](../../backend/src/modules/cleaning-management/cleaning-commands.controller.ts) | `POST /requests/assisted`, `POST /requests/operational`, `GET /departments/{departmentId}/locations` dhe `GET /departments/{departmentId}/categories` | `create_encounter_request(ASSISTED)`, `create_request(OPERATIONAL)`, `read_management_catalog` | `cleaning.request.create.assisted` dhe `encounter.read.assigned`, ose `cleaning.request.create.operational` sipas metodës. | Infermier në ekipin Care për episodin aktiv, ose personel me departament aktiv dhe zonë të autorizuar. | Infermierja e ekipit krijon kërkesën dhe katalogu kthen vendosjen e lejuar. [Skenari B](../../backend/test/database/cleaning-management.db-spec.ts#L584) | Infermierja e palidhur, spitali tjetër dhe vendi jashtë departamentit refuzohen. [Skenari B](../../backend/test/database/cleaning-management.db-spec.ts#L584) | Një kërkesë Workflow dhe një detyrë Hygiene në të njëjtin transaksion. | PASS | Kategoritë vijnë nga konfigurimi vendas i P02.10.01. |
| CLN-API-04 — Correct hospital, room and encounter context. | [Migrimi 28](../../backend/prisma/migrations/20261206103000_integrate_cleaning_management_contracts/migration.sql) | `POST /requests/self`, `POST /requests/assisted`, `POST /requests/operational` | `create_encounter_request`, `create_request` dhe kontrollet native `encounter_evidence`, `lock_active_location` | Lejet e krijimit për perspektivën e zgjedhur. | Spitali i zgjedhur nga konteksti, episod dhe dhomë aktive ose zonë operative me topologji të vlefshme. | Kërkesat e pacientit dhe infermieres projektojnë dhomën e pritshme. [Skenarët A dhe B](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Zëvendësimi i dhomës, episodit dhe spitalit refuzohen. [Skenari B](../../backend/test/database/cleaning-management.db-spec.ts#L584) | Provë Care e mbrojtur dhe zero identifikues pacienti ose episodi në Workflow të operacioneve të pastrimit. | PASS | Zonat operative duhet të jenë të konfiguruara në Org dhe Hygiene. |
| CLN-API-05 — Authorized cleaning-worker profile and inbox. | [Leximet e punëtorit](../../backend/src/modules/cleaning-management/cleaning-reads.service.ts) | `GET /workers/me`, `GET /departments/{departmentId}/tasks?perspective=worker`, `GET /tasks/{taskId}?perspective=worker` | `read_management_staff`, `read_management_tasks` | `cleaning.task.read.assigned`. | Punëtor aktiv, departament i vlefshëm dhe caktim aktual për detyrat. | Profili kthen departamentin dhe radha kthen detyrën e nisur me dhomën. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Revokimi dhe ricaktimi heqin detajet nga qasja e punëtorit. [Caktimi](../../backend/test/database/cleaning-management.db-spec.ts#L725) · [Gara](../../backend/test/database/cleaning-management.db-spec.ts#L1258) | Filtrat dhe kufiri zbatohen në SQL. Profili përdor fushat operative. | PASS | Lista vetjake përfshin vetëm departamentet aktuale. |
| CLN-API-06 — Cleaning assignment lifecycle integrity. | [Komandat e caktimit](../../backend/src/modules/cleaning-management/cleaning-commands.controller.ts) | `GET /departments/{departmentId}/workers`, `POST /tasks/{taskId}/assignments`, `POST /assignments/{assignmentId}/respond`, `GET /tasks/{taskId}/assignments` | `read_management_staff`, `assign_task`, `respond_assignment`, `read_management_assignments` | `cleaning.task.assign`, `cleaning.task.accept` ose leja e leximit sipas perspektivës. | Mbikëqyrës në departament dhe punëtor i pranueshëm. Vetëm i caktuari i përgjigjet ofertës. | Pranimi, refuzimi dhe ricaktimi ruajnë rreshtat historikë. [Prova](../../backend/test/database/cleaning-management.db-spec.ts#L725) | Punëtori si caktues, kandidati jashtë departamentit, përgjigjja e kolegut dhe versioni i vjetër refuzohen. [Prova](../../backend/test/database/cleaning-management.db-spec.ts#L725) | Përgjegjësi ekskluzive, version i detyrës dhe riprovë native. | PASS | Pranueshmëria vërtetohet sërish gjatë komandës. |
| CLN-API-07 — Authorized cleaning checklist retrieval. | [Leximet e checklistës](../../backend/src/modules/cleaning-management/cleaning-reads.controller.ts) | `GET /tasks/{taskId}/checklist`, me `attemptId` sipas rastit | `read_management_checklist`, `management_task_reader` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`. | Caktimi aktual i punëtorit ose mbikëqyrësi i departamentit. Përpjekja duhet t’i përkasë detyrës. | Dalja përmban revizionin, hapin e detyrueshëm, hapin opsional dhe rezultatin. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Punëtori i mëparshëm dhe punëtori i ri që kërkon përpjekjen e vjetër marrin 404. [Gara](../../backend/test/database/cleaning-management.db-spec.ts#L1258) | Projeksion deri në 64 pika me kyç mbi caktimin aktual. | PASS | Historiku i plotë i detyrës lexohet nga mbikëqyrësi i autorizuar. |
| CLN-API-08 — Checklist revision and evidence integrity. | [Konfigurimi i checklistës](../../backend/src/modules/cleaning-management/cleaning-configuration.controller.ts) dhe [ekzekutimi](../../backend/src/modules/cleaning-management/cleaning-commands.service.ts) | `GET/POST /checklists`, `GET/POST /checklists/{templateId}/revisions`, `POST /tasks/{taskId}/attempts/{attemptId}/items/{itemId}` | `configure_checklist`, `publish_checklist`, `read_management_checklist_catalog`, `record_check` | `cleaning.checklist.manage` ose `cleaning.checklist.record`. | Administrator me staf aktiv për publikim. Punëtori i caktuar me përpjekje aktive për evidencë. | Publikimi i ri ruan revizionin e punës së mëparshme. [Publikimi](../../backend/test/database/cleaning-management.db-spec.ts#L981) | Checklist pa hap të detyrueshëm dhe evidencë nga përpjekja e vjetër refuzohen. [Publikimi](../../backend/test/database/cleaning-management.db-spec.ts#L981) · [Korrigjimi](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Version dhe prova të pandryshueshme për pikën e përpjekjes. | PASS | Përmbajtja e checklistës vjen nga konfigurimi i autorizuar, me etiketa sintetike gjatë testimit. |
| CLN-API-09 — Authorized cleaning execution. | [Komandat e ekzekutimit](../../backend/src/modules/cleaning-management/cleaning-commands.service.ts) | `POST /tasks/{taskId}/start`, `POST /tasks/{taskId}/attempts/{attemptId}/items/{itemId}` | `start_task`, `record_check` | `cleaning.task.execute` dhe `cleaning.checklist.record` sipas komandës. | Punëtor aktiv në caktimin e pranuar dhe përpjekjen aktuale. | Fillimi krijon përpjekje dhe punëtori regjistron rezultatet. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Revokimi aktiv gjatë kërkesës jep 404 dhe nuk ruan rezultat. [Skenari E](../../backend/test/database/cleaning-management.db-spec.ts#L1220) | SQL kyç detyrën, cakton autorin dhe rrit versionin. Auditi dhe outbox-i kryhen bashkë. | PASS | Regjistrimi ruan një rezultat për pikë dhe përpjekje. |
| CLN-API-10 — Mandatory checklist completion and submission. | [Komanda e dorëzimit](../../backend/src/modules/cleaning-management/cleaning-commands.controller.ts) | `POST /tasks/{taskId}/submit`, `GET /tasks/{taskId}/checklist` | `submit_completion`, `evidence_complete`, `read_management_checklist` | `cleaning.task.completion.submit` dhe leja e leximit të detyrës. | Caktim i pranuar dhe përpjekje aktive me pikat e revizionit të lidhur. | Rezultatet e plota krijojnë një verifikim në `PENDING_VERIFICATION`. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Dorëzimi dhe mbyllja e parakohshme japin 409. [Skenarët A dhe C](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Dorëzimi verifikon versionin dhe ruan provën para pritjes për vendim. | PASS | Një rezultat i dështuar i regjistruar shkon për vendim dhe bllokon aprovimin. |
| CLN-API-11 — Authorized supervisor inspection inbox. | [Radha e inspektimit](../../backend/src/modules/cleaning-management/cleaning-reads.controller.ts) | `GET /departments/{departmentId}/inspections`, `GET /tasks/{taskId}`, `GET /tasks/{taskId}/attempts` | `read_management_tasks`, `read_management_attempts` | `cleaning.task.read.department` dhe `cleaning.task.verify` për radhën. | Mbikëqyrës aktual në departamentin e detyrës. | Dorëzimi shfaqet me `pendingVerificationId` dhe checklistën e përpjekjes. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Perspektiva e mbikëqyrësit vetëm me lejen e punëtorit jep 403. [HTTP](../../backend/test/cleaning-management.e2e-spec.ts#L162) | Faqe të kufizuara me verifikim aktual të lidhjes. | PASS | Radha përfshin vetëm dorëzimet në pritje. |
| CLN-API-12 — Independent inspection and verification. | [Vendimi i inspektimit](../../backend/src/modules/cleaning-management/cleaning-commands.controller.ts) | `POST /tasks/{taskId}/inspection` | `verify_completion` | `cleaning.task.verify` dhe lejet përkatëse të Workflow që kontrollon rutina native. | Mbikëqyrës aktiv i departamentit dhe identitet i ndryshëm nga dorëzuesi. | Mbikëqyrësi i pavarur merr vendimin pas shqyrtimit të evidencës. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Punëtori me rol të dyfishtë merr 404 për vetëaprovim. [Skenari C](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Versioni dhe prova e saktë e dorëzimit kontrollohen nën kyç. | PASS | Vendimi dëshmon punën e inspektuar në atë revizion. |
| CLN-API-13 — Inspection approval and rejection integrity. | [Vendimi dhe mbyllja](../../backend/src/modules/cleaning-management/cleaning-commands.service.ts) | `POST /tasks/{taskId}/inspection`, `POST /requests/{requestId}/finish` | `verify_completion`, `finish_request` | `cleaning.task.verify` për vendimin dhe `cleaning.task.assign` për mbylljen. | Mbikëqyrës i autorizuar. Vendimi kërkon përpjekje në pritje dhe mbyllja pozitive kërkon aprovimin. | Aprovimi çon në `VERIFIED`, mbyllja në `COMPLETED` dhe refuzimi e kthen punën në ekzekutim. [Skenari C](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Aprovimi mbi pikën e dështuar dhe mbyllja pas refuzimit japin 409. [Skenari C](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Vendimi i mëparshëm ruhet bashkë me auditin dhe historikun. | PASS | Arsyet e strukturuara bazohen në enum-in ekzistues të Hygiene. |
| CLN-API-14 — Corrective cleaning lifecycle. | [Përpjekjet dhe komandat](../../backend/src/modules/cleaning-management/cleaning-reads.service.ts) | `GET /tasks/{taskId}/attempts`, `GET /tasks/{taskId}/checklist` dhe komandat e evidencës e të inspektimit | `verify_completion`, `open_attempt`, `record_check`, `submit_completion` | Lejet e punëtorit për evidencë dhe mbikëqyrësit për inspektim. | Përpjekja korrigjuese i përket caktimit aktual dhe referon refuzimin. | Dëshmia e re pasohet nga riinspektim dhe mbyllje. Prova e refuzuar mbetet e lexueshme për mbikëqyrësin. [Skenari C](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Dorëzimi pa dëshmi të re dhe shkrimi në përpjekjen e vjetër refuzohen. [Skenari C](../../backend/test/database/cleaning-management.db-spec.ts#L791) | Refuzimi dhe lidhja e korrigjimit krijohen në të njëjtin transaksion. | PASS | Terminologjia dhe rregullat e ciklit vijnë nga P02.10.01. |
| CLN-API-15 — Authorized periodic cleaning schedule management. | [Konfigurimi i orareve](../../backend/src/modules/cleaning-management/cleaning-configuration.controller.ts) | `POST /schedules`, `GET/POST /schedules/{scheduleId}`, `GET /departments/{departmentId}/schedules` dhe `GET /schedules/{scheduleId}/revisions` | `save_schedule`, `read_management_schedules` | `cleaning.schedule.manage`. | Mbikëqyrës në departamentin e vendndodhjes dhe kategori e pranueshme. | Krijimi, leximi, tërheqja dhe historiku japin revizionet e ruajtura. [Skenari D](../../backend/test/database/cleaning-management.db-spec.ts#L852) | Punëtori dhe departamenti i gabuar refuzohen. Versioni i vjetër jep 409. [Skenari D](../../backend/test/database/cleaning-management.db-spec.ts#L852) | Revizionet mbeten të pandryshueshme dhe ruajnë parametrat lokalë. | PASS | Kalimi ditor ose javor përdor ditën ISO opsionale. |
| CLN-API-16 — Deterministic occurrence generation and duplicate prevention. | [Gjenerimi i rasteve](../../backend/src/modules/cleaning-management/cleaning-configuration.controller.ts) | `GET/POST /schedules/{scheduleId}/occurrences` | `generate_scheduled`, `read_management_occurrences` | `cleaning.schedule.manage`. | Caktim në departament, revizion aktiv dhe datë lokale e arritur. | Dy çelësa konkurrues prodhojnë një kërkesë dhe një event. Ora e përsëritur konvertohet në UTC. [Skenari D](../../backend/test/database/cleaning-management.db-spec.ts#L852) | Ditë e pasaktë, boshllëk DST, orar joaktiv dhe konflikt idempotence refuzohen. [Skenari D](../../backend/test/database/cleaning-management.db-spec.ts#L852) | Unikaliteti spital–orar–datë dhe kyçi i orarit mbrojnë rezultatin. | PASS | Gjenerim manual i autorizuar deri në një rast për thirrje. |
| CLN-API-17 — Authorized cleaning history and patient-facing progress. | [Leximet e progresit dhe historikut](../../backend/src/modules/cleaning-management/cleaning-reads.service.ts) | `GET /requests`, `GET /requests/{requestId}`, `GET /requests/{requestId}/history`, `GET /tasks/{taskId}/attempts` | `read_management_requests`, `read_management_history`, `read_management_attempts` | `cleaning.request.read.self`, `cleaning.audit.read` ose leja e perspektivës së detyrës. | Pacient i lidhur, nismëtar me marrëdhënie aktuale ose mbikëqyrës në departament. | Pacienti merr progresin deri në `COMPLETED`. Auditimi dhe përpjekjet lexohen me rend e faqe. [Skenari A](../../backend/test/database/cleaning-management.db-spec.ts#L412) | Cursor-i i huaj ose me filtra të ndryshuar dhe lidhja e revokuar refuzohen. [Skenari E](../../backend/test/database/cleaning-management.db-spec.ts#L1055) | Nënshkrim kontekstual, renditje me ID dhe UTC, dhënie e kufizuar e historikut. | PASS | Progresi i pacientit përmban vetëm gjendjen administrative. |
| CLN-API-18 — Patient privacy, operational authorization and hospital isolation. | [Guard-et dhe projeksionet](../../backend/src/modules/cleaning-management/cleaning-reads.controller.ts) | Çdo operacion P10 sipas inventarit | IAM, Care, Organization, `authorize` dhe `management_task_reader` | Leja e metodës, leja e perspektivës dhe lejet vendase të komandës ku zbatohen. | Spitali dhe roli i besuar, lidhja e burimit dhe marrëdhënia aktuale. | Punëtori lexon vetëm përmbajtjen operative dhe pacienti lexon progresin vetjak. [Skenari B](../../backend/test/database/cleaning-management.db-spec.ts#L584) | Ndërspitali, revokimi gjatë kërkesës, detyra tjetër dhe leximi gjenerik mbulohen nga refuzimet. [HTTP](../../backend/test/cleaning-management.e2e-spec.ts#L123) · [Skenari E](../../backend/test/database/cleaning-management.db-spec.ts#L1220) | RLS dhe grantet ekzistuese ruhen. Pas guard-it kryhet kontrolli transaksional. | PASS | Qasja klinike vazhdon vetëm në kontratat autoritative të Care. |
| CLN-API-19 — Transactional, Workflow and cross-domain safeguard integrity. | [Adapteri transaksional](../../backend/src/modules/cleaning-management/cleaning-commands.service.ts) dhe [kontratat ndërmjet domeneve](cleaning-compatibility.md) | Komandat P10, përfshirë `POST /tasks/{taskId}/priority` dhe `POST /requests/{requestId}/finish` | Komandat native dhe `hospitalflow_workflow.claim`, `retain_result`, `hospitalflow_cleaning.event` | Lejet e metodës. Për prioritetin kërkohen `cleaning.priority.manage`, `workflow.request.priority.manage` dhe `workflow.task.priority.manage`. | Kontekst i besuar i spitalit dhe autoritet aktual për burimin gjatë ekzekutimit ose riprovës. | Prioriteti ndryshon në të dy rekordet. Puna e përfunduar ruan okupimin, rezervimin, gjendjen e pajisjes dhe ambulancës. [Skenari A/F](../../backend/test/database/cleaning-management.db-spec.ts#L412) [Prioriteti native](../../backend/test/database/cleaning.db-spec.ts#L1390) | Dështimi në outbox rikthen versionin, evidencën dhe çelësin. Workflow gjenerik refuzon kapërcimin. [Rollback](../../backend/test/database/cleaning-management.db-spec.ts#L1130) · [Workflow](../../backend/test/database/cleaning-management.db-spec.ts#L584) | Kufizimet e Workflow dhe Hygiene mbrojnë një efekt për riprovë, audit dhe outbox atomik. | PASS | Kontratat e Transport, Equipment, Emergency dhe Ambulance ruajnë autoritetin e tyre. |
| CLN-API-20 — Production API, OpenAPI and complete regression validation. | [Specifikimi OpenAPI](openapi.json) dhe [provuesi i artefaktit](../../backend/test/support/compiled-api-runtime.ts) | 35 operacionet P10 dhe `GET /health` e `GET /health/ready` | Rutinat runtime nga migrimet 10 dhe 28 dhe nga manifesti | Lejet reale të metodave në principalin `hospitalflow_runtime`. | PostgreSQL i izoluar dhe identitete HTTPS sintetike. | Artefakti dhe regresioni i plotë sipas regjistrit. [Mbulimi](../../backend/test/database/cleaning-management.db-spec.ts#L1297) · [Regjistri](#regjistri-i-validimit) | Rrugët testuese japin 404. Ndalja e PostgreSQL jep 503 nga readiness dhe 200 nga liveness. [Prova](../../backend/test/database/cleaning-management.db-spec.ts#L1297) | OpenAPI, migrimet, katalogu, auditimet npm dhe përputhja e skedarëve të kompiluar verifikohen. | PASS | Pranim inxhinierik lokal. |

## Regjistri i validimit

Validimi përdori Node.js 24.22.1, npm 11.19.1, Prisma 7.10.1, Zod 4.6.7 dhe PostgreSQL 18.0. Testet e databazës dhe artefaktit përdorën loopback dhe identitete sintetike. Raportet Vitest janë në `<temp-P10>`. Artefakti u ndërtua në një dosje tjetër të izoluar `<artefakti>`. Komandat për backend-in u ekzekutuan nga `backend/`, me binarët lokalë nga `node_modules/.bin`.

| Suita | Skedarë | P09 | Shtuar | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 24 | 250 | 10 | 260 | 0 | 0 |
| HTTP E2E | 17 | 227 | 6 | 233 | 0 | 0 |
| PostgreSQL 18 | 27 | 657 | 13 | 670 | 0 | 0 |
| **Gjithsej** | **68** | **1 134** | **29** | **1 163** | **0** | **0** |

Krahasimi i raporteve verifikoi 1 134 testet e P09 sipas skedarit, grupit, titullit dhe shumëfishësisë. Të 13 skenarët P10 u ekzekutuan gjithashtu kundrejt procesit të kompiluar dhe verifikuan të 35 operacionet kundrejt OpenAPI. Rastet e përsëritura për artefaktin llogariten një herë në inventar. Krahasimi i artefaktit përputhi bajt për bajt 1 134 skedarë, prej tyre 378 JavaScript, dhe përjashtoi vetëm cache-n e kompilimit `.tsbuildinfo`. Health dhe readiness dhanë 200 me databazën aktive. Ndalja e databazës dha 503 nga readiness dhe 200 nga liveness. Rrugët e testimit dhe dokumentimit dhanë 404. [Skenarët HTTP me PostgreSQL](../../backend/test/database/cleaning-management.db-spec.ts) · [Provuesi i artefaktit](../../backend/test/support/compiled-api-runtime.ts)

| Komanda e ekzekutuar | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate` me `npm run build` dhe `npm run prisma:generate` nga hook-et | 0 | Build dhe gjenerim i Prisma Client 7.10.1. |
| `npm.cmd run prisma:validate` me konfigurim testimi loopback | 0 | Skema Prisma e vlefshme. |
| `npm.cmd run lint` dhe `tsc.cmd --noEmit --project tsconfig.json` në backend | 0, 0 | Lint me tipet dhe kontrolli TypeScript. |
| `tsc.cmd --noEmit` në mobile | 0 | TypeScript i MVP-së. |
| `vitest.cmd run --reporter=dot --reporter=json --outputFile.json=<temp-P10>/unit-release.json` | 0 | 260 unit. |
| `vitest.cmd run --config ./vitest.config.e2e.ts --maxWorkers=2 --reporter=dot --reporter=json --outputFile.json=<temp-P10>/http-verified.json` | 0 | 233 HTTP E2E. |
| `vitest.cmd run --config ./vitest.config.db.ts --reporter=default --reporter=json --outputFile.json=<temp-P10>/postgresql-verified.json` | 0 | 670 raste PostgreSQL, me `POSTGRES_BIN` të PostgreSQL 18. |
| `node scripts/openapi.mjs check` dhe `npm.cmd run openapi:validate` | 0, 0 | Kontrolli i drift-it, skemat, referencat dhe metadata e autorizimit. |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0, 0 | 92 lidhje të kontrolluara, 26 të Hygiene. |
| `vitest.cmd run --config ./vitest.config.db.ts test/database/database-integration.db-spec.ts -t 'verifies cross-domain RLS'` me `HOSPITALFLOW_WRITE_DB_MANIFEST=1` | 0 | Rigjenerim i manifestit nga katalogu real i një klasteri të izoluar. |
| `prisma migrate deploy` nga zero, nga P09 dhe në përsëritje | 0, 0, 0 | 28 migrime, ruajtje e të dhënave dhe zero në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda suitës PostgreSQL | 0 | Përputhje e skemës relacionale. |
| `npm.cmd run prepare:runtime -- <artefakti>`, `npm.cmd ci --omit=dev --offline --no-fund`, `npm.cmd ls --omit=dev --depth=0` | 0, 0, 0 | 132 paketa runtime nga cache lokale dhe varësitë direkte të zgjidhura. |
| `vitest.cmd run --config ./vitest.config.db.ts test/database/cleaning-management.db-spec.ts --reporter=verbose --reporter=json --outputFile.json=<temp-P10>/production-release.json` | 0 | Me `HOSPITALFLOW_P10_RUNTIME_ARTIFACT`, nisi `node --import <preload-loopback> dist/main.js` dhe provoi 35 operacione. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0` dhe `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0, 0 | Zero gjetje në të dy auditimet. |
| Krahasimet e raporteve, OpenAPI, PostgreSQL, SHA-256 dhe artefaktit me `node -` | 0 | Përputhje e baseline dhe e versionit të kompiluar. |
| `git diff --check` dhe `git status --short --branch --untracked-files=all` | 0, 0 | Dega e autorizuar, HEAD P07 dhe indeks i zbrazët. |

| Inventari | P09 | P10 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 117 / 104 | 152 / 134 |
| Migrime | 27 | 28 |
| Skema / tabela me RLS / politika | 17 / 247 / 263 | 17 / 247 / 263 |
| Çelësa të huaj / kufizime të tjera / indekse | 634 / 3 159 / 849 | 634 / 3 159 / 849 |
| Role IAM / leje / hartëzime | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / sync / worker | 439 / 5 / 9 | 451 / 5 / 9 |
| Lidhje transaksionale | 66 | 92 |

Të 117 operacionet e P09 dhe komponentët e tyre OpenAPI përputhen. Përputhen edhe 453 kontratat e mëparshme të rutinave të ekspozuara dhe inventari i skemave, tabelave, politikave dhe granteve. Të 27 migrimet pararendëse përputhen bajt për bajt me checksum-et e baseline. Të parët 25 u krahasuan gjithashtu me Git-in në `974448236df38211f291b32618c1d18f4d2878e2`. Migrimi 28 ka atributin `-text` dhe SHA-256 `f8b3625df660f0b2b15981bd2add7a5e99fbfcf9f20a44e5605c6abc1cadeab4`. Të 55 skedarët e snapshot-it të MVP-së mobile përputhen me hash-et e ruajtura. [Regjistri i migrimit](database-integration.md#regjistri-i-migrimit-p10) · [Manifesti](database-operation-manifest.json)

### Dështimet dhe korrigjimet

| Vëzhgimi | Kodi i parë | Korrigjimi |
| --- | ---: | --- |
| Prova fillestare e grantit priste 42501 edhe për një lexim me RLS të caktimeve. | 1 | Prova e populluar verifikoi nëntë refuzime dhe zero rreshta të dukshëm për leximin e lejuar nga RLS. |
| Lint sinjalizoi regex-in fillestar të karaktereve të kontrollit te etiketa. | 0 me paralajmërim | DTO-ja përdor kategorinë Unicode `Cc`. Lint-i final kaloi pa gjetje. |
| Kontrolli fillestar i lidhjes kërkoi që auditimi i kërkesës të shfaqej drejtpërdrejt në trupin e `create_request`. | 1 | Lidhja verifikon idempotencën native. Testet PostgreSQL verifikojnë efektet që `create_work` regjistron në audit dhe outbox. |
| Auditimet fillestare nuk arritën registry npm nga sandbox-i. | 1 | Thirrjet e autorizuara te registry npm përfunduan me kod 0 dhe zero gjetje. |
| Kontrolli binar i parë përfshiu cache-n e kompilimit `.tsbuildinfo`. | 1 | U krahasuan skedarët e emetuar dhe paketuar. Të gjithë 1 134 përputhen. |
| Një test ekzistues i inventarit të sigurisë HTTP kaloi kufirin 5 sekonda nën ngarkesë të kombinuar. | 1 | E gjithë suita u përsërit me dy procese, duke ruajtur afatin dhe pohimet. |
| Një ekzekutim paraprak u mbivendos me ndërtimin e komandës së prioritetit dhe përdori kontratë të papërditësuar. Po në atë ekzekutim, `pg_ctl stop` dha gabim për një fixture P09. | 1 | Build-i dhe prova e artefaktit final u kryen me të njëjtët skedarë të emetuar. Kontrolli pasues konfirmoi që klasteri i fixture-it nuk po ekzekutohej. |
| Një regresion PostgreSQL ruajti inventarin historik prej 23 hyrjesh Hygiene pas instalimit të 12 hyrjeve të miratuara. | 1 | Kontrolli tani krahason listën e saktë prej 35 emrash dhe vijon të verifikojë `SECURITY DEFINER`, `search_path` dhe RLS. |

### Skedarët e paketës

| Pjesa | Skedarët |
| --- | --- |
| Moduli | `backend/src/modules/cleaning-management/` me modulin, tri klasa kontrolluesish, dy shërbime, DTO-të, hartën e gabimeve dhe provat unit. Regjistrim te `backend/src/app.module.ts`. |
| Migrimi | `backend/prisma/migrations/20261206103000_integrate_cleaning_management_contracts/migration.sql` dhe `backend/prisma/migrations/README.md`. |
| Provat P10 | `backend/test/cleaning-management.e2e-spec.ts`, `backend/test/database/cleaning-management.db-spec.ts`, `backend/test/support/cleaning-fixture.ts` dhe `backend/test/support/compiled-api-runtime.ts`. |
| Regresioni | Inventarët e HTTP, PostgreSQL dhe migrimeve, `postgres-fixture.ts`, lidhja provuese P09 te `appointment-runtime.ts` dhe `backend/scripts/inspect-transaction-bindings.mjs`. |
| Dokumentimi | `AGENTS.md`, dokumenti aktual, `overview.md`, `backend-database-contracts.md`, `database-integration.md`, `database-operation-manifest.json` dhe `openapi.json`. |

Krahasimi me checkout-in hyrës numëroi 15 skedarë të rinj dhe 38 të modifikuar për P10. Ndryshimet e mëparshme të P08, P09 dhe mobile ruhen në degën `feature/hospitalflow-one-architecture`. Publikimi kërkon autorizimin e vet.

#### Inventari i saktë i skedarëve

<details>
<summary>15 skedarë të krijuar</summary>

- `backend/prisma/migrations/20261206103000_integrate_cleaning_management_contracts/migration.sql`
- `backend/src/modules/cleaning-management/cleaning-commands.controller.ts`
- `backend/src/modules/cleaning-management/cleaning-commands.service.ts`
- `backend/src/modules/cleaning-management/cleaning-configuration.controller.ts`
- `backend/src/modules/cleaning-management/cleaning-contracts.spec.ts`
- `backend/src/modules/cleaning-management/cleaning-contracts.ts`
- `backend/src/modules/cleaning-management/cleaning-errors.ts`
- `backend/src/modules/cleaning-management/cleaning-management.module.ts`
- `backend/src/modules/cleaning-management/cleaning-reads.controller.ts`
- `backend/src/modules/cleaning-management/cleaning-reads.service.ts`
- `backend/test/cleaning-management.e2e-spec.ts`
- `backend/test/database/cleaning-management.db-spec.ts`
- `backend/test/support/cleaning-fixture.ts`
- `backend/test/support/compiled-api-runtime.ts`
- `docs/architecture/cleaning-management-api.md`

</details>

<details>
<summary>38 skedarë të modifikuar</summary>

- `AGENTS.md`
- `backend/prisma/migrations/README.md`
- `backend/scripts/inspect-transaction-bindings.mjs`
- `backend/src/app.module.ts`
- `backend/test/appointment-management.e2e-spec.ts`
- `backend/test/database/ambulance.db-spec.ts`
- `backend/test/database/appointment-management.db-spec.ts`
- `backend/test/database/appointment.db-spec.ts`
- `backend/test/database/authorization.db-spec.ts`
- `backend/test/database/care.db-spec.ts`
- `backend/test/database/cleaning.db-spec.ts`
- `backend/test/database/communication.db-spec.ts`
- `backend/test/database/coordination.db-spec.ts`
- `backend/test/database/database-integration.db-spec.ts`
- `backend/test/database/doctor-management.db-spec.ts`
- `backend/test/database/emergency.db-spec.ts`
- `backend/test/database/equipment.db-spec.ts`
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
- `backend/test/support/appointment-runtime.ts`
- `docs/architecture/backend-database-contracts.md`
- `docs/architecture/database-integration.md`
- `docs/architecture/database-operation-manifest.json`
- `docs/architecture/openapi.json`
- `docs/architecture/overview.md`

</details>


## INT-01 — Konteksti i mbikëqyrësit dhe autorizimi i prioritetit

`GET /supervisors/me/departments` kërkon `cleaning.schedule.manage` dhe kthen faqet e departamenteve aktive të aktorit me rolin `CLEANING_SUPERVISOR` dhe caktim aktiv. Hyrja `hospitalflow_cleaning.read_supervisor_departments` përdor regjistrin Care të stafit. Kontrata `/workers/me` vazhdon për punëtorët me `CLEANER`. Listimi dhe publikimi i katalogut të checklistave kërkojnë `HOSPITAL_ADMIN` me `cleaning.checklist.manage`. Mbikëqyrësi me `cleaning.task.read.department` lexon checklistën fikse të detyrës së departamentit dhe me `cleaning.schedule.manage` përdor oraret dhe shfaqjet periodike në departamentin e autorizuar.

Për `POST /tasks/{taskId}/priority` NestJS, OpenAPI dhe PostgreSQL zbatojnë `ALL` për `cleaning.priority.manage`, `workflow.request.priority.manage` dhe `workflow.task.priority.manage`. SQL verifikon kontekstin e detyrës dhe të kërkesës përpara kthimit të një rezultati të ruajtur në regjistrin e riprovave. [Provimi i kombinimeve dhe riprovës](shared-contract-integration-int-01.md#gjetjet-e-verifikuara)
