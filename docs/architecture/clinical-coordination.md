# Koordinimi mjek–infermier në databazë — P02.06

Kërkesa `PATIENT_ASSISTANCE` përdor të njëjtin motor detyrash si P02.05. Një pacient me llogari të lidhur në mënyrë të autorizuar ose një profesionist me kontekst kujdesi mund ta hapë kërkesën. Një përgjegjës me lejet përkatëse krijon dhe cakton detyrën. Infermieri i caktuar e pranon, e nis dhe mund ta përfundojë pa eskalim. Menaxhimi i prioritetit dhe verifikimi i kërkuar mbeten operacione të workflow-t.

Kur nevojitet rishikim, infermieri që ka pranuar detyrën dhe po e ekzekuton krijon një eskalim, një detyrë rishikimi dhe një ofertë për mjekun e ekipit të episodit në të njëjtin transaksion. Mjeku pranon ofertën dhe nis detyrën. Ai regjistron një rezultat të strukturuar ose kërkon sqarim. Infermieri fillestar i përgjigjet sqarimit dhe konfirmon versionin efektiv të përgjigjes me një veprim të veçantë. Kur versioni kërkon ndjekje infermierore, konfirmimi krijon një detyrë të detyrueshme për të njëjtin infermier. Ekzekutimi dhe përfundimi i ndjekjes janë veprime të veçanta pas rishikimit.

Skemat ekzistuese `hospitalflow`, `hospitalflow_iam`, `hospitalflow_org`, `hospitalflow_care`, `hospitalflow_workflow` dhe `hospitalflow_meta` ruajnë përgjegjësitë e tyre. `hospitalflow_coordination` ruan lidhjet dhe historinë shtesë. Statusi dhe versioni optimist i kërkesës ose detyrës buron nga `service_requests` ose `tasks`. Ofertat dhe përfundimet e caktimeve burojnë nga `task_assignments`. Kategoria, konteksti pacient–episod, prioriteti, arsyeja e eskalimit dhe destinacioni burojnë nga P02.05. Konteksti i autorizimit buron nga IAM dhe ekipi i kujdesit i P02.04. [Workflow i përbashkët](shared-workflow.md) · [Pacientët dhe personeli](patient-staff-foundation.md).

## Marrëdhëniet

```mermaid
erDiagram
    ENCOUNTER |o--o{ SERVICE_REQUEST : kontekst
    SERVICE_REQUEST ||--o{ TASK : permban
    TASK ||--o{ TASK_ASSIGNMENT : histori
    TASK ||--o{ TASK_ESCALATION : eskalim
    TASK ||--o| REVIEW : detyra_infermierore
    TASK ||--o| REVIEW : detyra_e_mjekut
    TASK_ESCALATION ||--o| REVIEW : lidhja
    STAFF ||--o{ REVIEW : infermieri_fillestar
    REVIEW ||--o{ RESPONSE : versione
    STAFF ||--o{ RESPONSE : mjeku_autor
    RESPONSE ||--o| CLARIFICATION : sqarimi
    RESPONSE ||--o| ACKNOWLEDGMENT : konfirmimi
    STAFF ||--o{ CLARIFICATION : infermieri_autor
    STAFF ||--o{ ACKNOWLEDGMENT : infermieri_autor
    REVIEW ||--o| FOLLOW_UP : ndjekja
    ACKNOWLEDGMENT ||--o| FOLLOW_UP : versioni_i_autorizuar
    TASK ||--o| FOLLOW_UP : detyra_e_ndjekjes
```

Pacienti dhe spitali përcaktohen nga kërkesa e rishikimit përmes detyrave të lidhura. Çelësat kompozitë të kërkesës dhe detyrave ruajnë përputhjen e spitalit, pacientit dhe episodit. Lidhja me episodin është e detyrueshme për `PATIENT_ASSISTANCE`. Kërkesat operative përdorin modelin ekzistues të dhomave.

## Fjalori i të dhënave

Kolonat më poshtë janë `NOT NULL`. Identifikuesit përdorin `uuid`. Çdo `created_at` përdor `timestamptz(3) DEFAULT CURRENT_TIMESTAMP`. Çelësat parësorë `id` krijohen me `gen_random_uuid()`. Të gjithë çelësat e huaj të rinj përdorin `ON UPDATE RESTRICT ON DELETE RESTRICT`. [DDL i plotë dhe katalogu i grant-eve](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql).

| Tabela | Kolonat dhe roli i tyre | Çelësat dhe integriteti |
| --- | --- | --- |
| `reviews` | `id`, `hospital_id`, `request_id`, `nursing_task_id`, `doctor_task_id`, `escalation_id`, `staff_id` i infermierit fillestar, `created_at` | PK `id`. Unike `(hospital_id,id)`, `(hospital_id,request_id,id)`, `nursing_task_id`, `doctor_task_id`, `escalation_id`. Të dy detyrat lidhen me `tasks(hospital_id,request_id,id)`, eskalimi me `task_escalations(hospital_id,task_id,id)` duke përdorur ID-në e detyrës infermierore. Stafi lidhet me `staff(hospital_id,id)`. Detyrat origjinale dhe të rishikimit duhet të jenë të ndryshme. |
| `responses` | `id`, `hospital_id`, `review_id`, `staff_id` i mjekut autor, `ordinal integer`, `outcome response_outcome`, `created_at` | PK `id`. Unike `(hospital_id,review_id,id)` dhe `(hospital_id,review_id,ordinal)`. FK `(hospital_id,review_id)` te rishikimi dhe `(hospital_id,staff_id)` te stafi. `ordinal > 0`. |
| `clarifications` | `response_id` i kërkesës për sqarim, `hospital_id`, `review_id`, `staff_id` i infermierit, `answer clarification_answer`, `created_at` | PK `response_id`. FK `(hospital_id,review_id,response_id)` te versioni dhe `(hospital_id,staff_id)` te stafi. Një sqarim për çdo version që e kërkon. |
| `acknowledgments` | `response_id` i versionit të konfirmuar, `hospital_id`, `review_id`, `staff_id` i infermierit, `created_at` | PK `response_id`. Unike `(hospital_id,review_id,response_id)` për lidhjen e ndjekjes. FK me të njëjtën treshe te versioni dhe `(hospital_id,staff_id)` te stafi. |
| `follow_ups` | `review_id`, `hospital_id`, `request_id`, `response_id`, `task_id`, `created_at` | PK `review_id`, unik `task_id`. FK `(hospital_id,request_id,review_id)` te rishikimi, `(hospital_id,review_id,response_id)` te konfirmimi i saktë dhe `(hospital_id,request_id,task_id)` te detyra e ndjekjes. |

Indekset e kufizimeve unike mbulojnë gjetjen sipas detyrës, eskalimit, rishikimit dhe versionit. Indekset `(hospital_id,staff_id)` mbulojnë lidhjet me stafin në katër tabelat që e referencojnë. Migrimi shton çelësin unik `task_escalations(hospital_id,task_id,id)` për FK-në e rishikimit dhe indeksin `service_requests(hospital_id,encounter_id,status)` për kontrollin e mbylljes së episodit.

`response_outcome` ka vlerat `REVIEW_COMPLETED`, `ADDITIONAL_INFORMATION_REQUIRED` dhe `NURSING_FOLLOW_UP_REQUIRED`. `clarification_answer` ka `INFORMATION_PROVIDED` dhe `NO_CHANGE_REPORTED`. Këto shënojnë veprimet e koordinimit. Dokumentimi mjekësor, urdhrat, terapitë, referimet dhe përmbajtja e sqarimit kërkojnë specifikim të miratuar. Mekanizmi ruan konfirmimin e dhënies së informacionit dhe historinë e tij.

## Lejet dhe leximi i historisë

| Leja | Rolet spitalore | Konteksti |
| --- | --- | --- |
| `nursing.review.escalate`, `nursing.clarification.respond`, `nursing.response.acknowledge` | `NURSE`, `HEAD_NURSE` | Detyrë infermierore e pranuar dhe aktive, rol me lejen përkatëse, episod dhe ekip aktiv. Sqarimi, konfirmimi dhe zgjidhja i takojnë infermierit fillestar. |
| `nursing.follow.up.execute` | `NURSE`, `HEAD_NURSE` | Lejet bazë të detyrës, konfirmimi efektiv dhe oferta për të njëjtin infermier. |
| `doctor.review.accept`, `doctor.review.execute` | `DOCTOR` | Mjeku `PHYSICIAN` i ekipit aktiv të episodit. Oferta duhet të pranohet shprehimisht. |
| `doctor.review.route` | `HEAD_NURSE` | Menaxhim i autorizuar P02.05 dhe kontekst në episod. Ricaktimi lejohet para versionit të parë dhe caktimi i mëparshëm ruhet. |
| `doctor.response.create`, `doctor.response.amend`, `doctor.clarification.request` | `DOCTOR` | Mjeku i autorizuar me detyrë rishikimi të pranuar e në ekzekutim. Kërkesa për sqarim kërkon lejen e vet. |
| `clinical.coordination.history.read` | `DOCTOR`, `NURSE`, `HEAD_NURSE` | Kontekst aktiv në ekipin e kujdesit dhe caktim `ACCEPTED` ose `FINISHED` në detyrën infermierore ose në rishikim. |

Migrimi shton 11 leje dhe 20 lidhje rol–leje. Tre lidhje përdorin lejet e P02.05 `workflow.task.accept`, `workflow.task.reject` dhe `workflow.task.execute` për `DOCTOR`. Funksioni i përbashkët i përshtatshmërisë kontrollon njëkohësisht llojin e detyrës dhe të drejtat klinike. Për detyrat e zakonshme vendos kontrolli ekzistues i P02.05. Rishikimi kërkon mjek tjetër nga infermieri që e ka nisur eskalimin. Departamenti i eskalimit është destinacion organizativ i të njëjtit spital. Qasja te pacienti mbetet e lidhur me ekipin e episodit. Ndryshimi i statusit të profilit, spitalit, anëtarësisë, stafit, rolit ose caktimit mund të heqë qasjen.

| Sipërfaqja | `hospitalflow_runtime` | Rolet e tjera të aplikacionit |
| --- | --- | --- |
| `reviews`, `responses`, `clarifications`, `acknowledgments`, `follow_ups` | `USAGE` i skemës, `SELECT` vetëm kur `read_review` kalon sipas rreshtit. Politikat kufizuese mohojnë `INSERT` dhe `UPDATE`. `DELETE` dhe `TRUNCATE` nuk kanë grant. | `PUBLIC`, `anon`, `authenticated` dhe roli i sinkronizimit nuk kanë grant klinik. |
| Funksionet | `EXECUTE` në pesë operacionet e koordinimit dhe në predikatin `read_review`. | Pa ekzekutim të funksioneve të skemës. |
| Historiku dhe ndihmësit | Audit/outbox dhe ndihmësit e koordinimit janë të brendshëm. | Qasja e pronarit të migrimit përdoret në instalim dhe në fixture, me trigger që bllokojnë ndryshimin ose fshirjen e historikut klinik. |

Funksionet `SECURITY DEFINER` kanë `search_path = pg_catalog, pg_temp` dhe referenca të kualifikuara. SQL përdor identitetin e verifikuar nga `DatabaseService.transactionAs` dhe nxjerr autorin nga stafi aktiv. Kjo kontratë beson backend-in që vendos identitetin lokal të transaksionit. Kredenciali i runtime-it është kufi besimi dhe duhet të mbetet në backend. RLS e historikut kërkon episod dhe kontekst aktiv. Leximi i arkivit pas mbylljes së episodit pret rregullat e ruajtjes dhe autorizimit.

## Operacionet dhe gjendjet

| Operacioni | Aktori dhe kushti | Versioni dhe efekti | Audit i shtuar |
| --- | --- | --- | --- |
| `create_request`, `create_task`, `assign_task`, `respond_assignment`, `set_priority`, `advance_task` | Pacient i lidhur ose profesionist me kontekst për hapjen. Menaxher i autorizuar për krijim, caktim dhe prioritet. Infermier i caktuar për pranim dhe ekzekutim. | P02.05. Kërkesë `OPEN`, detyrë `ASSIGNED → ACCEPTED → IN_PROGRESS`, pastaj përfundim sipas varësive dhe verifikimit. | Ngjarjet e P02.05. |
| `escalate_to_doctor` | Infermieri që ka pranuar dhe nisur detyrën, leja e eskalimit, mjeku i përshtatshëm në episod, departament aktiv në të njëjtin spital. | Versioni i detyrës infermierore. Krijon eskalimin, rishikimin, ofertën e mjekut dhe varësinë `FINISH_TO_FINISH` në një transaksion. Lejohet një rishikim për detyrë infermierore. | `coordination.escalation.created`, `coordination.review.created`. |
| `respond_assignment`, `advance_task` për rishikimin | Mjeku i ofertës, lejet klinike të pranimit dhe ekzekutimit, konteksti i pacientit. Për ricaktim duhen `doctor.review.route` dhe lejet P02.05. | Versioni i rishikimit. Pranimi pasohet nga nisja. Përfundimi kërkon përgjigjen efektive të konfirmuar. Zbatohen rregullat e verifikimit të P02.05 kur kërkohen. | `coordination.review.accepted` së bashku me auditin standard të detyrës. |
| `submit_response` | Mjeku i caktuar, detyrë rishikimi `IN_PROGRESS`. Sqarimi efektiv duhet të ketë përgjigje para versionit pasues. Pas krijimit të ndjekjes çdo ndryshim kërkon pajtim klinik. | Versioni i detyrës së mjekut. Shkruan versionin e parë ose shton një version me `ordinal + 1`. Versioni me ordinalin më të madh është efektiv. | `coordination.response.submitted` ose `coordination.response.amended`, plus `coordination.response.superseded` për versionin e kaluar dhe `coordination.clarification.requested` kur duhet. |
| `supply_clarification` | Infermieri fillestar ende i caktuar, detyrë `IN_PROGRESS`, versioni efektiv kërkon sqarim. | Versioni i detyrës infermierore. Ruhet përgjigjja e strukturuar e lidhur me ID-në e atij versioni. Mjeku duhet të paraqesë version pasues. | `coordination.clarification.supplied`. |
| `acknowledge_response` | Infermieri fillestar ende i caktuar dhe version efektiv përfundimtar. | Versioni i detyrës infermierore. Konfirmimi lidhet me ID-në ekzakte. Pas ndryshimit të versionit kërkohet konfirmim tjetër. Kur kërkohet ndjekje, krijohet një ofertë e vetme për infermierin me varësi `FINISH_TO_START` nga përfundimi i mjekut. Detyra origjinale merr edhe varësinë `FINISH_TO_FINISH` nga ndjekja. | `coordination.response.acknowledged` dhe, kur aplikohet, `coordination.followup.created`. |
| `respond_assignment`, `advance_task` për ndjekjen | Infermieri që konfirmoi versionin, me lejen e ekzekutimit të ndjekjes dhe kontekst aktiv. | Versioni i ndjekjes. Pranimi, nisja dhe përfundimi janë të ndara. Nisja kërkon përfundimin e rishikimit. | `coordination.followup.started`, `coordination.followup.completed` dhe auditi i P02.05. |
| `resolve_review`, përfundimi i detyrës dhe `finish_request` | Infermieri fillestar zgjidh eskalimin pas rishikimit, konfirmimit dhe ndjekjes kur kërkohet. Infermieri përfundon detyrën e vet. Menaxheri i autorizuar mbyll kërkesën. | Versioni i detyrës infermierore për zgjidhjen. Versioni i kërkesës për mbylljen. Varësitë, verifikimi, caktimet aktive dhe eskalimet e pazgjidhura kontrollohen nga P02.05 dhe mbrojtjet e koordinimit. | `coordination.review.resolved` dhe audit standard. |
| `transition_encounter` | Aktori i lejuar nga P02.04 me kontekst aktiv. | P02.04 kyç episodin. Çdo kërkesë pacienti `OPEN` bllokon `COMPLETED` dhe `CANCELLED`. Pasi kërkesat zgjidhen, vlejnë parakushtet e zakonshme të episodit. | Auditi i P02.04. |

Korrigjimet shtojnë version. Pesë tabelat refuzojnë `UPDATE`, `DELETE` dhe `TRUNCATE`. Vetëm infermieri fillestar mund të konfirmojë një version dhe çdo version merr deri në një konfirmim. Konfirmimet e kaluara mbeten të dukshme për kontekstet e vlefshme. Ato vlejnë për versionin e tyre. Nëse krijohet ndjekja, ndryshimet e mëtejshme bllokohen edhe para nisjes së saj. Ndërrimi i mjekut pas përgjigjes dhe revokimi i caktimit të infermierit gjatë eskalimit të hapur kërkojnë pajtim. Një refuzim i ofertës nga mjeku mund të pasohet nga ofertë për një mjek të përshtatshëm përmes rrjedhës së autorizuar të ricaktimit. Një ofertë e refuzuar për ndjekjen mund të paraqitet sërish për të njëjtin infermier. Zëvendësimi i infermierit dhe pajtimi i ndjekjes mbeten të shtyrë.

## Transaksionet, dështimi dhe outbox-i

Veprimet e koordinimit kyçin kërkesën me `FOR UPDATE`, kontrollojnë versionin e detyrës dhe mbajnë lock të përbashkët te episodi dhe stafi aktiv. Mutacionet ndërmjet detyrave përditësojnë versionin e kërkesës. Shtimi i detyrës ose i një varësie po ashtu e përditëson kërkesën dhe mban rendin e grafit pa cikle. Gjatë krijimit të kërkesës së pacientit ndryshon `updated_at` i episodit pa ndryshuar statusin. Shkrimi i përbashkët i rreshtit të episodit e detyron një mbyllje me snapshot më të vjetër të rifillojë transaksionin. Në rrjedhën e zakonshme mbyllja kontrollon kërkesat pas kyçjes. [Izolimi i transaksioneve në PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html).

Çelësi idempotent i P02.05 përfshin spitalin, aktorin, operacionin, UUID-në e riprovimit dhe hash-in e parametrave. Riprovimi me të njëjtët parametra dhe autorizim të vlefshëm rikthen rezultatin. Konfirmimi kërkon që versioni të mbetet efektiv. Përsëritja me përmbajtje të ndryshme kthen `23505`. Versioni i vjetruar ose konflikti i izolimit kthen `40001`, konteksti i paautorizuar kthen `42501` dhe gjendja e palejuar zakonisht kthen `23514`. Rollback-u heq ndryshimet, auditin, outbox-in dhe regjistrin e idempotencës së veprimit.

Ngjarjet `coordination.*` përdorin `workflow_events` me aktorin dhe ID-në e transaksionit. Çdo ngjarje shton të njëjtin identifikues te `outbox.event_id`. Kontrata `schema_version=1` ka payload me `requestId` dhe `resourceId`. Sipas llojit të ngjarjes, `resourceId` identifikon eskalimin, rishikimin, versionin e përgjigjes ose detyrën e ndjekjes. Payload-i nuk përmban përmbajtje, rezultate, arsyen e eskalimit ose identitet pacienti. `published_at` mbetet `NULL`. Një publikues i autorizuar dhe konsumatorë idempotentë janë ende në backlog.

Një kërkesë pa eskalim mund të anulohet me rregullat ekzistuese kur detyrat dhe caktimet janë zgjidhur. Anulimi i rishikimit ose ndjekjes aktive dhe anulimi i detyrës infermierore me eskalim të hapur refuzohen. Rastet e hapura në episode që ishin mbyllur para këtij migrimi ruhen me historinë e tyre. Ekzekutimi i zakonshëm kundër tyre refuzohet dhe rikuperimi kërkon politikë të miratuar.

## Gjurmueshmëria dhe vendimet e mbetura

Në materialet e projektit disponohen rastet e MVP-së së pastrimit dhe kërkesat e kësaj pakete, pa identifikues të veçantë të miratuar për rastet mjek–infermier. Referencat në matricë përdorin shkronjat e detyrave të P02.06. Testet përdorin persona dhe episode sintetike.

| Detyra | Entiteti dhe veprimi | Kontrolli dhe prova |
| --- | --- | --- |
| A–C | `PATIENT_ASSISTANCE` me motorin ekzistues. Shënimi operacional me tekst të lirë mbetet i shtyrë. | Pacient me lidhje sintetike, dukshmëri sipas caktimit, prioritet i autorizuar, moslejim i pacientit të gabuar dhe përfundim pa eskalim. |
| D–E | `reviews`, eskalimi, oferta dhe varësia. | Rishikim atomik, pranim dhe nisje eksplicite, refuzim ndërspitalor, ndërrim mjeku dhe ruajtje e historisë. |
| F–H | `responses`, `clarifications`, versionimi dhe sqarimi. | Autor i verifikuar, përgjigje pas pranimit, sqarim i detyrueshëm, integritet kompozit dhe vetëm një fitues për versionin konkurues. |
| I–J | `acknowledgments`, `follow_ups` dhe dy varësitë e ndjekjes. | Version i saktë, konfirmim i përsëritur pa dublikatë, version i zëvendësuar, ndjekje e caktuar dhe përfundim i pavarur. |
| K–M | Gjendjet P02.05, mbyllja e kërkesës dhe episodit. | Kërkesat e hapura bllokojnë mbylljen, përfshirë garën me ndjekjen dhe krijimin e kërkesës. Episode të anuluara historikisht refuzojnë ekzekutim. |
| N–O | IAM, ekipi i kujdesit, RLS, grantet, historiku i pandryshueshëm. | Role PostgreSQL pa pronësi ose `BYPASSRLS`, mungesë identiteti, role dhe caktime të revokuara, profil dhe staf joaktiv, spital joaktiv, teknik dhe pastrues, gabime FK dhe mohim shkrimi direkt. |
| P–Q | `workflow_events`, `outbox` dhe `idempotency`. | Payload minimal V1, pa publikim, provë e rollback-ut dhe riprovimit për eskalim dhe përgjigje. |
| R–S | Migrimi i gjashtë dhe skema Prisma. | Aplikim nga zero, nga P02.05 dhe ripërsëritje, checksum-et dhe të dhënat e ruajtura, krahasim Prisma dhe verifikim i katalogut PostgreSQL. [Testet e koordinimit](../../backend/test/database/coordination.db-spec.ts). |

| Gjendja | Kërkesat |
| --- | --- |
| Implementuar | Rrjedhat e asistencës, autorizimi kontekstual në databazë, eskalimi, versionet, sqarimi i strukturuar, konfirmimi, ndjekja dhe mbyllja e kontrolluar. |
| Pjesërisht implementuar | Njoftimet përgatiten në outbox. Katalogu i stafit ruan rolet dhe kontekstin, me verifikim profesional ende të shtyrë. |
| Shtyrë | Sinkronizimi real i identitetit me Supabase, verifikimi real i pacientit, kontaktet dhe kontaktet emergjente, specializimet, verifikimi i licencave, pajtimi i rekordeve të pacientit, autorizimi klinik sipas departamentit, rikuperimi pas mbylljes së episodit, rihapja e detyrave, publikimi i outbox-it, arkivi klinik dhe integrimi i aplikacionit mobil. |
| Bllokuar nga specifikimi | Përmbajtja e shënimeve dhe sqarimeve, delegimi i konfirmimit, kërkesa të tjera për rishikim mbi të njëjtën detyrë, pajtimi pas ndryshimit ose refuzimit të ndjekjes, vizita mjekësore dhe referime. |
| Pa testim real | Sinkronizimi me identitetet e Supabase, operimi në produksion, verifikimi profesional dhe dërgimi i njoftimeve. |

Appointment Management mund të përdorë identitetin dhe anëtarësitë, katalogun e pacientëve dhe stafit, spitalet dhe departamentet dhe lidhjen e kontrolluar me episodin. Planifikimi, konfliktet e orarit, disponueshmëria dhe autorizimi për rezervim kërkojnë kritere të veçanta në paketën pasuese.

## Provat e verifikimit

Ekzekutimi u krye me PostgreSQL 18.0, Node.js 24.22.1, npm 11.19.1 dhe Prisma CLI, Client dhe Adapter PG 7.10.1. Fixture-i krijon instancë në `127.0.0.1` me portë të përkohshme, databazë të re dhe role të ndara. Verifikimi i objektivit kontrollon databazën, portën, versionin e PostgreSQL dhe rolin e migrimit përpara çdo komande Prisma që lidhet me databazën.

| Komanda | Rezultati | Dalja |
| --- | --- | --- |
| `npm.cmd run build` përfshirë `npm run prisma:generate` | Build i backend-it dhe gjenerim i Prisma Client 7.10.1 | 0 |
| `npm.cmd run lint` | Lint i burimit dhe testeve | 0 |
| `npm.cmd test` | 20 teste unitare | 0 |
| `npm.cmd run test:e2e` | 5 teste E2E | 0 |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<raport-i-përkohshëm>` | 146 teste PostgreSQL. 23 fondacion, 40 IAM, 31 organizim, 19 Care, 15 workflow, 18 koordinim | 0 |
| `npm.cmd run prisma:validate` | Skema valide me konfigurim lokal testimi | 0 |
| `prisma migrate deploy` në fixture | Gjashtë migrime nga zero, kalim nga pesë migrime me të dhëna dhe ripërsëritje | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` në fixture | Skema e aplikuar përputhet me modelin që mbulon Prisma. RLS dhe kufizimet PostgreSQL kontrollohen me katalogun dhe skenarët e databazës | 0 |
| `npm.cmd exec -- tsc --noEmit --incremental false` në backend | TypeScript i backend-it | 0 |
| `npm.cmd exec -- tsc --noEmit` në mobile | TypeScript i aplikacionit mobil | 0 |
| `npm.cmd run prepare:runtime -- <drejtori-e-përkohshme>` dhe `npm.cmd ci --omit=dev --offline` | Artefakt i veçuar me 131 paketa të instaluara. `node --input-type=module` importoi `PrismaClient`, `PrismaPg` dhe `ClinicalOutcome` nga artefakti | 0 për secilën |
| `npm.cmd audit`, `npm.cmd audit --omit=dev` | 0 gjetje në secilin audit. Baseline 0 dhe 0. P02.06 përdor versionet dhe lockfile-in e P02.05 | 0 për secilën |
| `git diff --check`, `git status --short --branch` | Kontrolli i whitespace-it dhe dega `feature/hospitalflow-one-architecture`. Pema e punës përmban edhe ndryshime nga paketat paraprake | 0 për secilën |

Totali është 171 teste të kaluara, duke përfshirë të 153 testet paraprake. Ekzekutimi i gjashtë suite-ve PostgreSQL zgjati 120.29 s në total. Suite-i i koordinimit raportoi 60.53 s, prej të cilave 4.33 s ishin trupat e testeve dhe rreth 56.20 s i përkisnin fixture-it, migrimeve, nisjes dhe mbylljes. Ekzekutimi përdori kufijtë e kohës të P02.05.

`Get-FileHash -Algorithm SHA256` konfirmoi përputhjen byte për byte për pesë migrimet ekzistuese. Suite-i inkremental krahasoi gjithashtu checksum-et e ruajtura te `hospitalflow_meta._prisma_migrations` dhe rreshtat e Hospital, IAM, Org, Care dhe Workflow. SHA-256 i migrimit të gjashtë është `7F55C875E7182D6BFBFE7F99F8413D62B29EDC0F2DD29F39E8C53FB4B79355B9`. Katalogu i aplikuar numëroi 39 tabela domeni, 23 role, 66 leje dhe 212 lidhje rol–leje.

Përpjekjet fillestare dështuan me dalje 1 në audit për shkak të qasjes së kufizuar në regjistrin npm, në `prisma validate` për shkak të emrit të databazës pa prapashtesën `_test` dhe në importin e artefaktit për shkak të thonjëzave të përpunuara nga PowerShell. Auditimet u përsëritën me qasje në regjistrin npm, validimi me emër lokal që plotëson kontratën e fixture-it dhe importi duke ia kaluar skriptin Node-it nga hyrja standarde.
