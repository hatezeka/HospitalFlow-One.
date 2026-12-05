# P06 — Backend-i i menaxhimit të pacientëve

Politikat e miratuara për kontaktin dhe historikun administrativ janë te [P06.02](#p0602--kontaktet-dhe-historiku-administrativ). P06 dhe P06.01 ruajnë kontratat dhe provat e fazave përkatëse.

## Kërkesat dhe burimet

P06 zbaton menaxhimin e pacientëve mbi bazën e miratuar P02.04, vetëqasjen e P03.05.01 dhe kontratat API të P04–P05. Kërkimi në dokumentet e projektit dhe specifikimin e P02.04 gjeti kriteret inxhinierike të Care, Workflow dhe autorizimit. Dokumentet `MODELI.md`, `BISEDAT.md` dhe `HARTA.md` trajtojnë MVP-në e pastrimit. Gjurmueshmëria ndaj një katalogu të veçantë origjinal Patient Management me Use Cases, User Stories dhe Acceptance Criteria mbetet e paverifikuar. Identifikuesit PAT-01–PAT-20 vijnë nga P06. [Baza e pacientëve dhe personelit](patient-staff-foundation.md) · [Vetëqasja e autorizuar](contextual-authorization-rls.md) · [Pranimi i Workflow](shared-workflow-backend-acceptance.md)

## Operacionet HTTP

Prefiksi i tabelës është `/api/v1/hospitals`. Çdo metodë kërkon Bearer, profil aktiv, `X-Hospital-Id` dhe të gjitha lejet e deklaruara. Kolona SQL përdor skemën `hospitalflow_care` përveç aty ku shënohet `hospitalflow_workflow`. OpenAPI dokumenton edhe DTO-të, statuset dhe header-at. [OpenAPI 3.1.2](openapi.json) · [Kontrata e sigurisë](backend-security-contracts.md) · [Kodi Patient Management](../../backend/src/modules/patient-management)

| Metoda dhe rruga | Lejet | Operacioni autoritativ dhe rezultati |
| --- | --- | --- |
| `POST /patients` | `patient.record.create` | `register_patient(uuid,text)` → 201, `patientId`, `Location`. |
| `GET /patients/me` | `identity.membership.read.self` | `own_verified_patient_context(uuid,uuid)` dhe RLS i `patients` → 200, identiteti vetjak, kodi i rekordit dhe statusi VERIFIED. |
| `GET /patients` | `patient.record.read.assigned` + `encounter.read.assigned` | `patients`, `encounters`, `can_care(uuid,uuid,text)` → 200, faqe profesionale. |
| `GET /patients/{patientId}` | Të njëjtat dy leje | I njëjti filtër profesional me UUID të saktë → 200 ose 404. |
| `POST /patients/{patientId}/encounters` | `encounter.create` | `register_encounter(uuid,uuid,text,hospitalflow_care.encounter_type)` → 201, UUID e episodit dhe `REGISTERED`. |
| `GET /patients/{patientId}/encounters` | `patient.record.read.assigned` + `encounter.read.assigned` | Prindi i autorizuar, RLS e `encounters` dhe marrëdhënia e saktë spital–pacient → 200, faqe episodesh. |
| `GET /encounters/{encounterId}` | `encounter.read.assigned` | `encounters` sipas RLS → 200, identiteti, tipi, gjendja dhe kohët e episodit. |
| `POST /encounters/{encounterId}/activate` | `encounter.lifecycle.manage` | `transition_encounter(uuid,uuid,hospitalflow_care.encounter_status)` me `ACTIVE` → 200. |
| `POST /encounters/{encounterId}/complete` | `encounter.lifecycle.manage` | E njëjta rutinë me `COMPLETED` → 200. |
| `POST /encounters/{encounterId}/cancel` | `encounter.lifecycle.manage` | E njëjta rutinë me `CANCELLED` → 200. |
| `GET /encounters/{encounterId}/locations` | `encounter.read.assigned` | RLS e `encounters` dhe `encounter_locations` → 200, vendndodhja aktuale ose historiku. |
| `POST /encounters/{encounterId}/location` | `encounter.location.manage` | `move_encounter(uuid,uuid,uuid,uuid,uuid,uuid,uuid)` me pritshmëri `NULL` → 200 dhe `locationId`. |
| `POST /encounters/{encounterId}/transfer` | `encounter.location.manage` | `move_encounter` me destinacion dhe `expectedLocationId` → 200 dhe UUID e vendndodhjes rezultuese. |
| `POST /encounters/{encounterId}/location/release` | `encounter.location.manage` | `move_encounter` me destinacion bosh dhe `expectedLocationId` → 200 dhe `locationId: null`. |
| `GET /encounters/{encounterId}/care-team` | `encounter.read.assigned` | RLS e `encounters` dhe `care_team_assignments` → 200, ekipi aktual ose historiku i caktimeve. |
| `POST /encounters/{encounterId}/care-team` | `care.team.assignment.manage` | `set_team_assignment(uuid,uuid,uuid,hospitalflow_care.care_team_kind,boolean)` me `true` → 200. |
| `POST /encounters/{encounterId}/care-team/end` | `care.team.assignment.manage` | E njëjta rutinë me `false` → 200 për caktimin e mbyllur. |
| `POST /patients/me/requests` | `identity.membership.read.self` + `workflow.request.create` | `own_verified_patient_context` dhe `hospitalflow_workflow.create_request(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)` → 201, `requestId`, `Location`. |
| `GET /patients/me/requests` | `identity.membership.read.self` + `workflow.request.read.self` | Vetëkonteksti Care dhe RLS e `hospitalflow_workflow.service_requests` → 200, faqe kërkesash vetjake. |
| `GET /patients/me/requests/{requestId}` | Të njëjtat dy leje | I njëjti filtër i pacientit dhe anëtarësisë me UUID të saktë → 200 ose 404. |

## Integriteti i operacioneve

- **Regjistri.** Kodi kanonik `recordCode` ka 1–32 shenja ASCII dhe është unik brenda spitalit. Care krijon `TEMPORARY` dhe `ACTIVE`, gjeneron UUID dhe auditon aktorin. Një dublikatë kthen konflikt të strukturuar. Verifikimi real i identitetit dhe lidhja e llogarisë mbeten kompetencë e veçantë. [Migrimi Care](../../backend/prisma/migrations/20261130140000_create_patient_staff_foundation/migration.sql)
- **Vetëqasja.** Adapteri Care kontrollon lidhjen përmes funksionit të migrimit 21 brenda transaksionit. Kërkohet pacient aktiv dhe i verifikuar i lidhur me profilin e anëtarësisë aktuale. Identiteti merret nga serveri. Pacienti vetjak dhe pacientët e një mjeku që ka edhe rol pacienti përdorin porta të veçanta. `verify_patient(uuid,uuid)` dhe `set_patient_account(uuid,uuid,uuid,boolean)` mbeten operacione të principalit të sinkronizimit. [Migrimi i vetëqasjes](../../backend/prisma/migrations/20261205100000_integrate_patient_self_access_context/migration.sql) · [Adapteri Care](../../backend/src/modules/contextual-access/care-context.service.ts)
- **Qasja profesionale.** Kërkimi dhe detaji kërkojnë lejen e leximit të pacientit, lejen e episodit dhe një caktim Care aktual. Një rol administrativ ose caktim departamenti pa marrëdhënie Care nuk jep qasje klinike. Filtrat lejojnë vetëm kodin e saktë dhe `TEMPORARY` ose `VERIFIED`. Lista filtron burimet e padukshme. Detaji tregon të njëjtin 404 për burimin e padukshëm dhe atë që mungon. [Politikat Care](../../backend/prisma/migrations/20261130140000_create_patient_staff_foundation/migration.sql) · [Projeksionet](../../backend/src/modules/patient-management/patient-reads.service.ts)
- **Episodet.** Regjistrimi kërkon anëtarësi, leje dhe personel aktiv. Trigger-i Care verifikon pacientin aktiv të të njëjtit spital. Llojet e lejuara janë `OUTPATIENT`, `INPATIENT` dhe `EMERGENCY`. Regjistrimi krijon një episod `REGISTERED`. Një operacion i veçantë aktivizon episodin pas caktimit profesional. Lista përdor `status=ACTIVE` për episodet aktuale dhe kthen të gjitha përputhjet e autorizuara. Care RLS lejon `REGISTERED` dhe `ACTIVE`. Historia terminale ruhet në PostgreSQL. [Integriteti i episodeve](patient-staff-foundation.md)
- **Vendndodhja.** PostgreSQL zgjidh dhe verifikon dhomën, repartin, departamentin dhe shtratin. Kur përfshihet shtrati i synuar ose aktual, funksioni kërkon edhe `bed.assignment.manage`. Indeksi i okupimit aktiv dhe kyçjet e shtratit vendosin fituesin e alokimit konkurrues. Konflikti ose destinacioni i pavlefshëm ruajnë gjendjen e mëparshme. Transferimi i përhershëm dhe lirimi kërkojnë UUID e vendndodhjes aktuale. Kur destinacioni përputhet me vendndodhjen, rutina kthen UUID ekzistuese. Operacioni native i transportit të brendshëm ruan përgjegjësinë e përkohshme dhe bllokon lëvizjen e përhershme gjatë asaj përgjegjësie. [Kontrata Care](patient-staff-foundation.md) · [Transporti i brendshëm](internal-patient-transport.md)
- **Ekipi.** Regjistruesi i episodit mund të caktojë personel të përshtatshëm në fazën `REGISTERED`. Pas kësaj, aktori duhet të ketë marrëdhënie Care dhe lejen përkatëse. PostgreSQL verifikon anëtarësinë aktive të punonjësit, spitalin, llojin `PHYSICIAN` ose `NURSE` dhe unikësinë e mjekut përgjegjës. Caktimet e mbyllura ruhen në historik dhe qasja e punonjësit të larguar rivlerësohet në çdo lexim. [Shërbimi i episodeve](../../backend/src/modules/patient-management/encounter.service.ts)
- **Asistenca.** Kategoria vendoset në server si `PATIENT_ASSISTANCE`. Workflow verifikon që episodi `REGISTERED` ose `ACTIVE` përket pacientit aktiv. Po i njëjti scope transaksional mban lidhjen vetjake dhe krijimin e kërkesës. `Idempotency-Key` është UUID për funksionin native `create_request`. Ripërdorimi i çelësit me të njëjtin payload kthen të njëjtin UUID kur konteksti mbetet i autorizuar. Përmbajtja tjetër kthen 409. Trigger-i regjistron `service_requests.created` dhe outbox-in një herë. [Kontratat transaksionale](transactional-domain-services.md) · [Aplikimi i asistencës](../../backend/src/modules/patient-management/patient.service.ts)
- **Gjurmimi.** Lista dhe detaji filtrojnë spitalin, pacientin e verifikuar dhe anëtarësinë që ka hapur kërkesën. Përgjigjja ka vetëm identifikuesit e kërkesës dhe episodit, gjendjen dhe datat. Kjo e ruan ndarjen edhe kur i njëjti profil ka leje profesionale. [RLS e Workflow](workflow-api-verifications-dependencies-escalations.md)
- **Mbyllja.** Care kontrollon gjendjen, liron ekipin në të njëjtin transaksion dhe kërkon lirimin e mëparshëm të vendndodhjes. Trigger-at ruajnë detyrimet e hapura në Workflow dhe kufizimet e koordinimit klinik, transportit, laboratorit, radiologjisë, farmacisë, ushqyerjes dhe dorëzimit emergjent. Kur një guard refuzon mbylljen, ekipi dhe evidenca e mëparshme mbeten aktive. Kufizimi zbatohet mbi episodin në sistem. Vendimet për lëvizjen fizike i takojnë procesit klinik të autorizuar. [Care](patient-staff-foundation.md) · [Integrimi i bazës](database-integration.md)

## Kufijtë teknikë dhe kontratat e përgjigjes

Kontrolluesit përdorin guard-et dhe validimin global. `ContextualOperationService` riverifikon lejet në `HospitalContextService.execute` dhe ekzekuton SQL të parametrizuar me `hospitalflow_runtime`. Ndryshimet e Care përdorin një provë të vetme transaksionale. Një rezultat i pakonfirmuar i commit-it ruan 503 `TRANSACTION_OUTCOME_UNKNOWN`. Gabimi i pritshmërisë së vendndodhjes ruan 409 `EXPECTED_VERSION_CONFLICT`. Kontratat Care për regjistrim, tranzicion e ekip mbështeten në gjendjen, kyçjet dhe kufizimet native. Kontrolli i vetëm i versionit në këto komanda është UUID e vendndodhjes për lëvizjen dhe lirimin.

Listat përdorin `LIMIT + 1` brenda PostgreSQL me madhësi 1–100, parazgjedhje 20. Renditja zbritëse përdor timestamp-in e projeksionit dhe UUID për barazitë. Cursor-i nënshkruhet dhe lidhet me koleksionin, rendin, spitalin, subjektin, anëtarësinë dhe filtrat. Leximet e historikut të vendndodhjes dhe ekipit përdorin `scope=history`. Parazgjedhja është `current`. Koha del në UTC me tri shifra milisekondash. Çdo përgjigje e API-së merr `X-Request-Id`, `Cache-Control: no-store` dhe formatin e versionuar të suksesit ose gabimit. [Kontratat e përgjigjeve](api-response-pagination-contracts.md) · [Kontrata SQL](backend-database-contracts.md) · [Manifesti i lejeve](database-operation-manifest.json)

## Boshllëqet që kërkojnë autorizim të databazës

Një test me `hospitalflow_runtime` dhe një pacient sintetik të verifikuar tregon `1` pacient të dukshëm dhe `0` episode, vendndodhje e caktime të dukshme edhe kur evidenca ekziston. Koha dhe scope-i i qasjes klinike ruhen nga PostgreSQL. I njëjti principal nuk ka `UPDATE` mbi `patients`, nuk mund të ekzekutojë funksionet e identitetit dhe nuk ka leje `workflow.task.read.assigned` si pacient. `service_requests` nuk ka kolonë për përshkrimin. Testi mbulon edhe gabimin e DB-së që rezulton nga shkrimi direkt. [Testet e runtime-it të kufizuar](../../backend/test/database/patient-management.db-spec.ts)

| Kriteret | Kontrata additive e propozuar për miratim të veçantë |
| --- | --- |
| PAT-05 | Pas miratimit të fushës minimale, `hospitalflow_care.update_patient_demographics(uuid,uuid,timestamptz,text)` me `(hospital,patient,expected_updated_at,display_name)` → `TABLE(patient_id uuid, updated_at_utc text)`. Kërkon leje të miratuar për ndryshimin demografik dhe kontekst profesional. Fusha e propozuar dhe rregullat e auditit kërkojnë miratim. Kodi, spitali, verifikimi dhe statusi përjashtohen nga kjo komandë. |
| PAT-09, PAT-10 | `hospitalflow_care.read_own_encounters(uuid,uuid,text,timestamptz,uuid,integer)` me `(hospital,patient,status,before_at,before_id,max_rows)` → `TABLE(encounter_id uuid, encounter_type text, status text, opened_at_utc text, closed_at_utc text)`. Përdor `own_verified_patient_context` dhe kufirin maksimal 101. Qasja pas mbylljes për pacientin dhe profesionistët kërkon politikë të miratuar. |
| PAT-09, PAT-14 | `hospitalflow_care.read_own_encounter_location(uuid,uuid,uuid)` me `(hospital,patient,encounter)` → `TABLE(location_id uuid, room_id uuid, bed_id uuid, started_at_utc text)` për vendndodhjen aktive. `hospitalflow_care.read_own_care_team(uuid,uuid,uuid,timestamptz,uuid,integer)` me `(hospital,patient,encounter,before_at,before_id,max_rows)` → `TABLE(assignment_id uuid, duty text, started_at_utc text)`. Të dyja kërkojnë lidhjen e verifikuar dhe episodin e saktë. |
| PAT-15 | `hospitalflow_workflow.create_patient_assistance(uuid,uuid,uuid,text,uuid)` me `(hospital,patient,encounter,description,retry_key)` → `uuid`. Kërkon lidhjen vetjake, `workflow.request.create`, kufi të miratuar të përshkrimit dhe ruajtje të kufizuar. Hash-i idempotent duhet të përfshijë përshkrimin e validuar. Outbox-i dhe log-et përjashtojnë tekstin. |
| PAT-16 | `hospitalflow_workflow.read_own_patient_request_progress(uuid,uuid,uuid)` me `(hospital,patient,request)` → `TABLE(request_id uuid, request_status text, progress_status text, verification_outcome text, escalation_state text)`. Kërkon vetëkontekst, `workflow.request.read.self`, autorësinë dhe një fjalor minimal të miratuar të gjendjeve për pacientin. |

Propozimi për çdo nënshkrim të tabelës është `REVOKE ALL ON FUNCTION <nënshkrimi> FROM PUBLIC, anon, authenticated, hospitalflow_identity_sync, hospitalflow_notification_worker` dhe `GRANT EXECUTE ON FUNCTION <nënshkrimi> TO hospitalflow_runtime`. Rutinat e propozuara duhet të validojnë inputet dhe lejet në DB dhe të përdorin `SECURITY DEFINER` me `search_path` të fiksuar. Propozimi kufizon grantet te funksionet dhe ruan RLS e tabelat ekzistuese. Zbatimi i rutinave kërkon miratim të veçantë.

## Dorëzimi për P07

P07 duhet të ripërdorë `patientId`, `encounterId` dhe ekipin aktiv nga Care, si dhe portat native të koordinimit dhe Workflow për kërkesën, detyrën, caktimin dhe tranzicionet e infermierit. Anëtarësia dhe roli verifikohen veçmas nga marrëdhënia aktive e ekipit, departamenti ose caktimi që kërkon operacioni. Vendndodhja e përhershme mund të lexohet nga kontrata Care ku ka leje. Lëvizjet e përkohshme dhe përgjegjësitë e hapura mbeten në domenet përkatëse. Politikat për verifikimin real të identitetit, korrigjimin e të dhënave, historikun pas mbylljes, rezultatet e vonuara dhe rikuperimet përjashtimore kërkojnë miratim. [Koordinimi klinik](clinical-coordination.md) · [Workflow](shared-workflow-backend-acceptance.md)

## Matrica PAT-01–PAT-20

| Kriteri | Statusi | Evidenca ose kufizimi |
| --- | --- | --- |
| PAT-01 | PASS | Regjistrim 201, UUID i qëndrueshëm, dublikatë 409 në të njëjtin spital, izolim ndërspitalor, audit dhe zero lidhje automatike. |
| PAT-02 | PASS | Vetëprofil nga lidhja e verifikuar, ndarje nga qasja profesionale dhe refuzim 404 pas revokimit. |
| PAT-03 | PASS | Kërkim sipas kodit ose verifikimit, RLS, faqe të kufizuara dhe cursor i lidhur me subjektin e filtrat. |
| PAT-04 | PASS | Detaj i pacientit të caktuar. Mungesa e marrëdhënies, departamenti i palidhur, roli administrativ dhe spitali tjetër refuzohen. |
| PAT-05 | BLOCKED | Modeli Care s'ka fusha demografike të miratuara ose rutinë përditësimi. Runtime-i pa privilegj UPDATE refuzon shkrimin direkt. |
| PAT-06 | PASS | Vetëm lidhja aktive dhe e verifikuar jep vetëqasje. Runtime-i i HTTP ka zero grant për dy rutinat e sinkronizimit Care. |
| PAT-07 | PASS | Regjistrimi konfirmon rolin dhe punonjësin aktiv, pacientin aktiv të të njëjtit spital dhe tipin e episodit. |
| PAT-08 | PASS | Aktivizim i veçantë nga regjistrimi. PostgreSQL refuzon tranzicionet e pavlefshme dhe rolet pa kontekst. |
| PAT-09 | PARTIAL | Profesionisti merr të gjitha episodet aktive të autorizuara dhe vendndodhjen e tyre. Leximi vetjak klinik kërkon projeksion SQL. |
| PAT-10 | PARTIAL | Faqosja dhe përkatësia e pacientit u provuan për episodet e dukshme. Historia terminale dhe leximi vetjak kërkojnë politikë dhe kontratë. |
| PAT-11 | PASS | Alokim i dhomës dhe shtratit, një fitues për të njëjtin shtrat dhe ruajtje e okupimit gjatë transportit të përkohshëm. |
| PAT-12 | PASS | Transferim dhe lirim me `expectedLocationId`. Dështimi ruan alokimin ekzistues. |
| PAT-13 | PASS | Caktim dhe mbyllje e caktimit me kontroll Care, staff i përshtatshëm, mjek përgjegjës unik dhe ruajtje e historikut. |
| PAT-14 | PARTIAL | Ekipi aktual dhe historiku për profesionistin e autorizuar janë funksionalë. Projeksioni vetjak për pacientin kërkon kontratë. |
| PAT-15 | PARTIAL | Asistenca krijohet me lidhje të verifikuar, episod të saktë, idempotencë, audit dhe outbox. Përshkrimi i ruajtur s'ka kontratë native. |
| PAT-16 | PARTIAL | Lista dhe detaji japin gjendjen e kërkesës vetjake. Progresi i detyrave, verifikimi dhe eskalimi i minimizuar kërkojnë kontratë të kufizuar. |
| PAT-17 | PASS | Refuzim dhe rollback për vendndodhje ose përgjegjësi të hapur, përfundim pas Workflow, anulim i autorizuar dhe historik i ruajtur. |
| PAT-18 | PASS | ACL dhe RLS, izolim spitalor, kontroll i lidhjeve dhe lejeve të revokuara, ndarje e vetëkontekstit dhe pastrim i subjektit në pool. |
| PAT-19 | PASS | Një scope runtime, një krijim nën konkurrencë me një audit dhe outbox, rollback, konflikt versioni dhe ruajtje e rregullave të Workflow. |
| PAT-20 | PASS | Operacionet e reja dhe ato ekzistuese u ekzekutuan nga artefakti. Regresioni i plotë dhe krahasimi i inventarit dokumentohen më poshtë. |

## Validimi inxhinierik

**Rezultati P06 është PARTIAL.** U plotësuan 14 kritere, 5 u mbuluan pjesërisht dhe 1 mbeti i bllokuar nga kontrata e databazës.

| Suita | Baza | Kaluan | Dështuan | Anashkaluar |
| --- | ---: | ---: | ---: | ---: |
| Unit | 219 | 224 | 0 | 0 |
| HTTP E2E | 190 | 202 | 0 | 0 |
| Integrim PostgreSQL 18 | 598 | 608 | 0 | 0 |
| Gjithsej | 1 007 | 1 034 | 0 | 0 |

Krahasimi kontrolloi çdo rast bazë sipas skedarit, grupit, titullit dhe shumëfishësisë. Provat e reja përdorën NestJS me konfigurim të zakonshëm, principalin e kufizuar dhe identitete sintetike. Ato verifikuan një alokim fitues nën konkurrencë, ruajtjen e vendndodhjes pas dështimit të transferimit, një kërkesë nën riprovim konkurrent, ruajtjen e auditit dhe outbox-it, revokimin gjatë kufirit guard–transaksion dhe mbylljen e episodit pas përfundimit të detyrës së Workflow. [Unit](../../backend/src/modules/patient-management/patient-contracts.spec.ts) · [HTTP](../../backend/test/patient-management.e2e-spec.ts) · [PostgreSQL](../../backend/test/database/patient-management.db-spec.ts)

Artefakti me 132 paketa runtime u nis nga `dist/main.js` me konfigurim prodhimi, PostgreSQL 18 në loopback dhe autentikim HTTPS sintetik. U verifikuan përgjigje 200 ose 201 për të 20 operacionet P06 dhe për të 38 operacionet ekzistuese. Rastet refuzuese të kontratave përkatëse mbuluan 400, 401, 403, 404 dhe 409. Root, liveness dhe readiness kthyen 200 në gjendje të shëndetshme. Pas ndalimit të databazës readiness ktheu 503, ndërsa liveness ktheu 200. Rrugët e testimit, dokumentimit dhe proceseve teknike kthyen 404 në artefakt. Krahasimi i artefaktit të mëparshëm dhe OpenAPI të ri verifikoi kontrata identike për 38 operacione, me rritje nga 33 në 49 rrugë dhe nga 38 në 58 operacione. [OpenAPI](openapi.json)

Deploy i pastër aplikoi 22 migrime. Deploy i përsëritur raportoi zero migrime në pritje. Diff i Prisma me `--exit-code` dha 0. Hash-et SHA-256 për të 22 skedarët përputhen me bazën para P06 dhe me regjistrin e databazës së izoluar. Migrimi i fundit `20261205110000_integrate_workflow_authorized_read_contracts` dha `5409335e2ee2492b52dcaa4a21cc108785b9ef6c6c31c45bdf5c9061762bc20c` nga të dy burimet. Katalogu verifikoi 17 skema, 245 tabela me RLS, 261 politika, 23 role, 338 leje, 776 hartëzime, 411 funksione runtime, 5 funksione të sinkronizimit dhe 9 të worker-it të njoftimeve. P06 shtoi zero tabela dhe zero migrime. [Regjistri](database-integration.md) · [Prova e katalogut](../../backend/test/database/database-integration.db-spec.ts) · [Inventari runtime](database-operation-manifest.json)

| Komanda efektive | Kodi final |
| --- | ---: |
| `npm.cmd run openapi:generate` përfshirë build dhe `prisma generate` | 0 |
| `.\node_modules\.bin\nest.cmd build` | 0 |
| `npm.cmd run lint` | 0 |
| `.\node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json` në backend | 0 |
| `.\node_modules\.bin\tsc.cmd --noEmit` në mobile | 0 |
| `npm.cmd run prisma:validate` me konfigurimin testues | 0 |
| `.\node_modules\.bin\vitest.cmd run` me raporte default dhe JSON | 0 |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts` me raporte default dhe JSON | 0 |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts` me raporte default dhe JSON | 0 |
| `node <temp>/compare-inventory.mjs` dhe `node <temp>/compare-openapi.mjs` | 0 / 0 |
| `npm.cmd run openapi:validate` dhe `node scripts/openapi.mjs check` | 0 / 0 |
| `npm.cmd run prepare:runtime -- <temp>/artifact-live` | 0 |
| `npm.cmd --prefix <temp>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 |
| `node <temp>/smoke.mjs` me `initdb`, `pg_ctl`, `psql`, `prisma migrate deploy` dy herë dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0 |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0 |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 |

Të dy auditimet npm raportuan zero gjetje para dhe pas P06. Prisma CLI, Client dhe Adapter raportuan 7.10.1 dhe Zod raportoi 4.6.7. Hash-et e skemës Prisma, manifestit të operacioneve, paketës npm dhe lockfile-it mbetën identike.

Rastet fillestare të setup-it zbuluan një profil sintetik të paplotë dhe emrin e databazës jashtë listës së lejuar. U plotësua profili dhe u shtua emri i saktë vetëm në fixture. Kontrolli OpenAPI i mëparshëm lejonte vetëm prefiksin Workflow. Ai tani lejon edhe prefikset e autorizuara të P06 dhe vazhdon të kontrollojë mungesën e rrugëve testuese dhe të kredencialeve. Prova fillestare e mbylljes konfirmoi 409 për një kërkesë Workflow pa detyrë të përfunduar. Testi i plotë kaloi duke kryer krijimin, caktimin, pranimin, nisjen dhe përfundimin e detyrës së autorizuar. Auditimet e nisura brenda sandbox-it morën kodin 1 nga qasja te regjistri. Auditimet e autorizuara ndaj regjistrit publik përfunduan me kodin 0.

## Skedarët dhe gjendja Git

| Gjendja | Skedarët |
| --- | --- |
| Krijuar | `backend/src/modules/patient-management/patient-management.module.ts`, `patient.controller.ts`, `patient-self.controller.ts`, `encounter.controller.ts`, `patient.service.ts`, `encounter.service.ts`, `patient-reads.service.ts`, `patient-contracts.ts`, `care-operation-errors.ts`, `patient-contracts.spec.ts` në të njëjtën dosje. |
| Krijuar | `backend/test/patient-management.e2e-spec.ts`, `backend/test/database/patient-management.db-spec.ts` dhe ky dokument. |
| Modifikuar | `backend/src/app.module.ts`, `backend/src/modules/contextual-access/care-context.service.ts`, `backend/test/openapi.e2e-spec.ts`, `backend/test/workflow-api.e2e-spec.ts`, `backend/test/database/postgres-fixture.ts`, `docs/architecture/overview.md`, `docs/architecture/openapi.json`, `AGENTS.md`. |

Komandat e Vitest përdorën `--reporter=default --reporter=json --outputFile=<temp>/<suita>.json` për krahasimin e inventarit. Dega aktive ishte `feature/hospitalflow-one-architecture`. Ndryshimet mbeten në pemën lokale të punës. Verifikimi përdori vetëm databaza të izoluara dhe identitete sintetike.

## P06.01 — Kontrata aktuale

P06.01 zbaton projeksionet administrative të vetëshërbimit që mbështeten nga lidhja e verifikuar e migrimit 21. Kontratat e mëparshme të koduara në këtë dokument dhe rezultatet e P06 ruhen si evidencë historike. Kërkesat e autorizuara u morën nga P06, P06.01 dhe baza Care e P02.04. Katalogu i veçantë i identifikuesve të Use Cases, User Stories dhe Acceptance Criteria origjinale mbetet i paverifikuar.

| Operacioni i ri nën `/api/v1/hospitals` | Leja | Projeksioni |
| --- | --- | --- |
| `GET /patients/me/encounters` | `identity.membership.read.self` | UUID, tipi, statusi `REGISTERED` ose `ACTIVE` dhe koha e hapjes. Filtri opsional `status=ACTIVE` kthen të gjitha episodet aktuale të autorizuara. |
| `GET /patients/me/encounters/{encounterId}/location` | `identity.membership.read.self` | UUID e episodit dhe e alokimit, UUID e dhomës dhe shtratit kur ka, si dhe koha e fillimit të alokimit. |
| `GET /patients/me/encounters/{encounterId}/care-team` | `identity.membership.read.self` | UUID e caktimit, përgjegjësia `PHYSICIAN` ose `NURSE` dhe koha e fillimit. Rreshtat përfshijnë caktime aktive dhe ende të vlefshme. |
| `GET /patients/me/requests/{requestId}/progress` | `identity.membership.read.self` dhe `workflow.request.read.self` | UUID e kërkesës dhe episodit, gjendja Workflow, kohët UTC, përshkrimi i dërguar ose `null` dhe numëruesit e progresit. |

API-ja përdor Bearer, `X-Hospital-Id`, lejet e riverifikuara në transaksion, `X-Request-Id` dhe `Cache-Control: no-store`. Listat kanë madhësi deri në 100 dhe renditen sipas kohës UTC dhe UUID-së. Cursor-i lidhet gjithashtu me UUID-në e pacientit aktual dhe filtrat e kërkesës. Marrëdhëniet konsultohen në secilën faqe. Leximi i autorizuar ekzekutohet me `READ COMMITTED` pas kyçjes së përkatësisë IAM dhe lidhjes së verifikuar. Kërkimi i një episodi jashtë përkatësisë jep refuzim ose zero të dhëna sipas kontratës së rrugës. [Kontratat SQL](backend-database-contracts.md#p0601--rutinat-e-vetëshërbimit-dhe-asistencës) · [OpenAPI](openapi.json)

Leximi i vendndodhjes tregon alokimin administrativ të përhershëm nga Care dhe marrëdhëniet e Hospital Organization. Prania fizike verifikohet përmes procesit operacional të autorizuar. Transporti i përkohshëm mbetet në kontratën ekzistuese. Projeksioni i ekipit jep përgjegjësitë e vlefshme për episodin. Publikimi i emrit të personelit dhe i historikut të ekipit kërkon politikë përkatëse.

Komanda ekzistuese `POST /patients/me/requests` pranon `description` opsional, tekst jo bosh prej deri në 500 karakteresh Unicode pa karaktere kontrolli. Teksti ruhet i plotë në `hospitalflow_workflow.patient_assistance_details` në transaksionin e kërkesës ekzistuese. Përshkrimi është pjesë e fingerprint-it kur dërgohet. Riprovimi me përmbajtje të njëjtë kthen të njëjtën UUID. Ndryshimi ose heqja e përshkrimit me të njëjtin çelës kthen 409. Kërkesat e vjetra ruajnë fingerprint-in gjashtëelementësh. Auditimi dhe outbox-i mbajnë identifikuesit e ngjarjes, pa tekstin e përshkrimit. Rrugët e vjetra të listës dhe detajit ruajnë formën e përgjigjes. Projeksioni i ri i progresit kthen përshkrimin për kërkuesin e autorizuar.

`tasks` numëron gjendjet aktuale Workflow nga krijimi deri te përfundimi dhe anulimi. `verifications` numëron provat e regjistruara, përfshirë përpjekjet e mëparshme të refuzuara ose të anuluara. `escalations` numëron eskalimet e hapura dhe të zgjidhura. Gjendja e kërkesës vjen nga rreshti autoritativ Workflow. Përfundimi i detyrës dhe vendimi i verifikimit mbeten të dallueshëm nga përfundimi i kërkesës. Projeksioni kufizohet te agregatet operative dhe përjashton identifikuesit e punonjësve, arsyet e eskalimeve, grafikun e detyrave dhe përmbajtjen klinike.

### Vendimet e qeverisjes

- **PAT-05 mbetet BLOCKED.** Duhet miratim për emrin e preferuar të shfaqjes, telefonin dhe email-in e kontaktit, përfshirë burimin dhe procesin e verifikimit të secilës fushë. Emri ligjor, datëlindja dhe identifikuesit zyrtarë kërkojnë autoritet të veçantë identiteti. Propozimi minimal është `update_patient_demographics(uuid,uuid,timestamptz,text)` për vetëm emrin e preferuar, me spital, pacient, `expected_updated_at` dhe tekst të validuar. Aktori i propozuar është punonjës regjistri i deleguar me autorizim të shprehur për spitalin. Vendimi duhet të përcaktojë miratimin, verifikimin, qëllimin, auditin me aktor e kohë dhe ruajtjen e historikut. UUID-ja, spitali, lidhja, statusi i verifikimit, të dhënat klinike dhe IAM mbeten jashtë këtij propozimi.
- **PAT-10 mbetet PARTIAL.** Është implementuar historia administrative brenda episodeve të hapura të pacientit. Duhet përcaktuar kush mund të lexojë metadata terminale të episodeve të përfunduara ose anuluara, cilat fusha, afati, si revokohet qasja dhe si auditohet. Përmbajtja klinike, qasja profesionale pas mbylljes dhe rezultatet e vonuara kërkojnë vendime të ndara. Rutinat e reja përjashtojnë gjendjet terminale dhe Care RLS vazhdon të kërkojë marrëdhënien aktive profesionale.

### Dorëzimi P07

P07 mund të mbështetet te identiteti i verifikuar, UUID-ja e episodit, ekipi Care, rolet dhe rutinat Workflow për caktimin dhe ekzekutimin. Operacionet e personelit duhet të përdorin autorizimin profesional ekzistues. Projeksionet e mësipërme kanë kufi të posaçëm për vetëshërbimin e pacientit. Historia terminale, rezultatet e vonuara dhe qeverisja demografike mbeten varësi të dokumentuara.

### Matrica e konsoliduar PAT-01–PAT-20

| Kriteri | Statusi | Evidenca ose kufizimi |
| --- | --- | --- |
| PAT-01 | PASS | Regjistrimi Care me UUID spitalore, dublikatë 409, audit dhe zero lidhje automatike. |
| PAT-02 | PASS | Vetëprofili përdor lidhjen aktive dhe të verifikuar të migrimit 21. |
| PAT-03 | PASS | Kërkimi profesional ruan RLS, filtrat e lejuar dhe faqosjen e kufizuar. |
| PAT-04 | PASS | Detaji profesional kërkon marrëdhënie aktive në spitalin përkatës. |
| PAT-05 | BLOCKED | Mungojnë vendimi për fushat e redaktueshme dhe autorizimi përkatës. |
| PAT-06 | PASS | Verifikimi dhe lidhja e llogarisë kontrollohen nga kontrata e dedikuar e sinkronizimit. |
| PAT-07 | PASS | Regjistrimi i episodit ruan kontrollin e pacientit, spitalit dhe aktorit. |
| PAT-08 | PASS | Aktivizimi është tranzicion i kontrolluar, i veçantë nga regjistrimi. |
| PAT-09 | PASS | Pacienti i lidhur lexon të gjitha episodet e veta aktive dhe alokimin e autorizuar. |
| PAT-10 | PARTIAL | Historia administrative për episodet e hapura është e provuar. Historia terminale dhe përmbajtja klinike presin politikë të miratuar. |
| PAT-11 | PASS | Alokimi ruan unikësinë e okupimit dhe kufijtë e transportit. |
| PAT-12 | PASS | Transferimi kontrollon gjendjen e pritur dhe ruan alokimin kur dështimi zhbën transaksionin. |
| PAT-13 | PASS | Caktimi ruan vlefshmërinë e personelit dhe mjekun përgjegjës unik. |
| PAT-14 | PASS | Vetëshërbimi kthen përgjegjësitë e vlefshme dhe aktive të ekipit të vet. |
| PAT-15 | PASS | Përshkrimi ruhet në detajin privat dhe hyn në fingerprint kur jepet. Ruhet riprovimi i kërkesave historike. |
| PAT-16 | PASS | Kërkuesi i verifikuar lexon përshkrimin dhe progresin e minimizuar të detyrave, verifikimeve dhe eskalimeve. |
| PAT-17 | PASS | Mbyllja ruan mbrojtjet Care, Workflow, transportit dhe domeneve klinike. |
| PAT-18 | PASS | U provuan revokimi, ndarja e roleve, refuzimi ndërspitalor, cursor-i i vjetër dhe transaksionet me snapshot të fiksuar. |
| PAT-19 | PASS | Kërkesa, detaji, çelësi, auditi dhe outbox-i ruajnë atomikën dhe kontekstin e transaksionit. |
| PAT-20 | PASS | Regresioni, OpenAPI, migrimet, katalogu dhe të 62 operacionet e artefaktit u verifikuan. |

### Validimi P06.01

**P06.01 kalon korrigjimet teknike të autorizuara.** P06 i konsoliduar mbetet **PARTIAL** me 18 kritere PASS, 1 PARTIAL dhe 1 BLOCKED.

| Suita | Baza P06 | Kaluan | Dështuan | Anashkaluar |
| --- | ---: | ---: | ---: | ---: |
| Unit | 224 | 225 | 0 | 0 |
| HTTP E2E | 202 | 203 | 0 | 0 |
| PostgreSQL 18 | 608 | 616 | 0 | 0 |
| **Gjithsej** | **1 034** | **1 044** | **0** | **0** |

Krahasimi sipas skedarit, grupit, titullit dhe shumëfishësisë gjeti të 1 034 rastet e P06. P06.01 shtoi 10 raste. Provat mbuluan instalimin e pastër, kalimin e populluar 22→23, riekzekutimin, checksum-et, RLS dhe grantet. Skenari HTTP me PostgreSQL të kufizuar provoi dy episode të lejuara aktive, faqosjen, alokimin, Care-team, përshkrimin, idempotencën, rollback-un e detajit me audit e outbox, refuzimin, ridërgimin dhe miratimin e verifikimit, si dhe hapjen e zgjidhjen e eskalimit përmes Workflow, si dhe revokimin para dhe gjatë leximit. [Unit](../../backend/src/modules/patient-management/patient-contracts.spec.ts) · [HTTP](../../backend/test/patient-management.e2e-spec.ts) · [Integrimi](../../backend/test/database/patient-management.db-spec.ts)

Artefakti i kompiluar me 132 paketa runtime u nis në loopback dhe testoi 62 operacione me përgjigje sipas OpenAPI 3.1.2. Prova përdori autentikim HTTPS sintetik, kreu revokim të lidhjes dhe konfirmoi 404 për rrugët e testimit dhe Swagger. Liveness dhe readiness dhanë 200 me databazë aktive. Ndalimi i instancës së testimit la liveness në 200 dhe readiness ktheu 503. Krahasimi i kontratave nga 58 operacione në 49 rrugë te 62 në 53 rrugë gjeti vetëm fushën e re opsionale në një kontratë ekzistuese. [OpenAPI](openapi.json)

| Komanda apo kontrolli | Kodi final |
| --- | ---: |
| `npm.cmd run openapi:generate` me build NestJS dhe `prisma generate` | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run lint` | 0 / 0 |
| `tsc.cmd --noEmit -p tsconfig.json` në backend dhe `tsc.cmd --noEmit` në mobile | 0 / 0 |
| `vitest.cmd run --reporter=default --reporter=json --outputFile=<temp>/unit.json` | 0 |
| `vitest.cmd run --config ./vitest.config.e2e.ts --reporter=default --reporter=json --outputFile=<temp>/http.json` | 0 |
| `vitest.cmd run --config ./vitest.config.db.ts --reporter=default --reporter=json --outputFile=<temp>/postgresql.json` | 0 |
| `npm.cmd run openapi:validate` dhe `node scripts/openapi.mjs check` | 0 / 0 |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 / 0 |
| `node <temp>/compare-openapi.mjs`, `node <temp>/compare-catalog.mjs` dhe `node <temp>/compare-inventory.mjs` | 0 / 0 / 0 |
| `npm.cmd run prepare:runtime -- <temp>/artifact-verified` dhe `npm.cmd --prefix <temp>/artifact-verified ci --omit=dev --offline --no-fund --loglevel=error` | 0 / 0 |
| `node <temp>/smoke.mjs`, përfshirë deploy, riekzekutim dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0, zero gjetje |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0, zero gjetje |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 |

Ekzekutimi i parë i plotë PostgreSQL dha kodin 1 për tri pritshmëri testimi. Numri i tabelave të Workflow ndryshoi nga 10 në 11 dhe lista e rutinave të kufizuara mori `read_own_patient_request_progress`. Prova historike e migrimit 21 krahasoi skemën e vjetër me modelin e migrimit 23 dhe mori kodin Prisma 2. U korrigjuan pritshmëritë e sakta të katalogut dhe krahasimi i historikut përdor skemën e atij versioni. Suitës historike të kontekstit spitalor iu fiksua migrimi 22 për të mbajtur krahasimin e saktë të atij katalogu. Provat Care, Workflow dhe të katalogut aktual u ekzekutuan edhe mbi migrimin 23. Kontrollet e refuzimit të leximit direkt u zgjeruan për tabelën e re. Të tre rastet kaluan në riprovim dhe në regresionin e plotë përfundimtar. Paralajmërimi lint për operatorin spread mbi tekstin Unicode u zgjidh duke përdorur `Array.from` me të njëjtin kufi karakteresh.

### Skedarët e P06.01

- U krijua `backend/prisma/migrations/20261205120000_integrate_patient_self_service_contracts/migration.sql`.
- U përditësuan `backend/prisma/schema.prisma`, `backend/prisma/migrations/README.md`, `backend/scripts/inspect-transaction-bindings.mjs` dhe `AGENTS.md`.
- Te `backend/src/modules/patient-management/` u përditësuan `patient-contracts.ts`, `patient-contracts.spec.ts`, `patient-reads.service.ts`, `patient-self.controller.ts` dhe `patient.service.ts`.
- Te testet u përditësuan `backend/test/patient-management.e2e-spec.ts` dhe, në `backend/test/database/`, `patient-management.db-spec.ts`, `patient-self-access.db-spec.ts`, `postgres-fixture.ts`, `integration-catalog.ts` dhe suitët `ambulance`, `appointment`, `authorization`, `care`, `cleaning`, `communication`, `coordination`, `database-integration`, `emergency`, `equipment`, `hospital`, `hospital-context`, `identity-sync`, `laboratory`, `nutrition`, `pharmacy`, `radiology`, `transport` dhe `workflow`.
- Te `docs/architecture/` u përditësuan `patient-management-api.md`, `backend-database-contracts.md`, `database-operation-manifest.json`, `database-integration.md`, `overview.md` dhe `openapi.json`.

Dega aktive ishte `feature/hospitalflow-one-architecture`. Statusi Git ruajti 10 hyrjet e gjurmuara me ndryshime dhe 28 hyrjet e pagjurmuara nga fillimi. Migrimi i ri gjendet nën dosjen tashmë të pagjurmuar `backend/prisma/`. Hash-et e varësive npm dhe të skedarit mobil të MVP-së përputhen me bazën.

## P06.02 — Kontaktet dhe historiku administrativ

P06.02 miraton dy politika lokale. Pacienti i lidhur dhe i verifikuar lexon dhe përditëson telefonin dhe email-in e vet të kontaktit. Po ky pacient mund të lexojë metadatat administrative të episodeve të veta në katër gjendjet e Care. Burimet janë kërkesa P06 dhe kriteret e saj inxhinierike, kontrata P06.01, baza P02.04 dhe miratimi i P06.02. Katalogu i veçantë origjinal i use cases, user stories dhe kritereve të pranimit nuk u gjet në burimet lokale.

Të tri operacionet janë nën `/api/v1/hospitals/patients/me`. Secili kërkon Bearer, `X-Hospital-Id`, profilin dhe anëtarësinë aktive, lidhjen aktive me pacientin e verifikuar, lejen bazë `identity.membership.read.self` dhe lejen e dedikuar. Përgjigjet japin `X-Request-Id`, `Cache-Control: no-store` dhe strukturën ekzistuese për gabimet. [OpenAPI](openapi.json) · [Kontratat SQL](backend-database-contracts.md#p0602--kontaktet-dhe-historiku-administrativ)

| Metoda dhe rruga | Leja e dedikuar | Kontrata |
| --- | --- | --- |
| `GET /contact` | `patient.contact.manage.self` | `telephone`, `email` dhe `version`. Pacienti pa rresht kontakti merr të dyja fushat `null` me versionin 0. |
| `PATCH /contact` | `patient.contact.manage.self` | Kërkon `expectedVersion` dhe të paktën njërën nga fushat `telephone` ose `email`. Një fushë e lënë jashtë ruhet dhe `null` e pastron. Versioni i vjetruar kthen `409 EXPECTED_VERSION_CONFLICT`. |
| `GET /encounters/history` | `encounter.history.read.self` | Kthen `encounterId`, `type`, `status`, `openedAt`, `activationRecordedAt` dhe `closedAt`. Filtri `status` pranon `REGISTERED`, `ACTIVE`, `COMPLETED` dhe `CANCELLED`. Pa filtër përfshihen të katër gjendjet. |

### Fushat e kontaktit dhe ruajtja

Care ruan kontaktin e deklaruar nga pacienti në `hospitalflow_care.patient_contacts` me një rresht për çiftin spital–pacient. Telefoni pranon formatin ndërkombëtar sintaksor `+` me 2–15 shifra, me shifrën e parë 1–9. Email-i pranon formatin e dokumentuar ASCII me maksimum 254 shenja gjithsej, 64 në pjesën lokale dhe etiketa DNS deri në 63. Formatet Unicode dhe adresat me pjesë lokale të cituar mbeten jashtë kontratës. Vlerat ruhen siç dërgohen dhe statusi i tyre është i paverifikuar.

Kufiri i komandës është telefon dhe email kontakti. UUID-ja, spitali, emri ligjor, datëlindja, identifikuesit zyrtarë, verifikimi, lidhja e llogarisë, email-i i Supabase Auth, rikuperimi i llogarisë, rolet, lejet dhe të dhënat klinike mbeten nën kontratat e tyre përkatëse. `PATCH` zgjidh pacientin dhe aktorin në server. DTO-ja strikte refuzon fushat shtesë.

Ndryshimi real rrit versionin një herë. Një komandë me version të saktë dhe vlera të njëjta kthen versionin aktual. Rreshti dhe auditi ruhen në të njëjtin transaksion. Auditi regjistron operacionin, emrat e fushave të ndryshuara, versionin, anëtarësinë, subjektin dhe transaksionin. Vlerat e kontaktit ruhen vetëm në tabelën private. Mutacioni përdor kontroll versioni, pa çelës idempotence. Një rezultat i panjohur i commit-it përdor kontratën e gabimit ekzistues dhe kërkon rilexim përpara një komande tjetër.

### Historiku administrativ dhe kufijtë e qasjes

Faqosja përdor rend zbritës sipas `openedAt` dhe UUID-së. API-ja pranon 1–100 rreshta me parazgjedhje 20. PostgreSQL kufizon çdo kërkesë në 101 rreshta për të përcaktuar faqen pasuese. Cursor-i i nënshkruar lidh spitalin, subjektin, anëtarësinë, pacientin, instancën e lidhjes aktive dhe filtrin. Çdo faqe verifikon sërish lejet dhe lidhjen. Rilidhja me të njëjtin ose një pacient tjetër kërkon një cursor të ri.

`openedAt` është koha e regjistrimit. `activationRecordedAt` pasqyron timestamp-in e eventit të pandryshueshëm të auditit Care për kalimin `REGISTERED → ACTIVE` dhe mund të jetë `null` kur evidenca mungon. `closedAt` vjen nga episodi dhe përfaqëson përfundimin ose anulimin. Kohët serializohen në UTC me milisekonda. Lista ekzistuese `GET /encounters` vazhdon të kthejë vetëm episodet `REGISTERED` dhe `ACTIVE`, me projeksionin e vet ekzistues.

Detajet klinike, përfshirë diagnozat, shënimet, rezultatet laboratorike, raportet radiologjike dhe barnat, varen nga kontratat e domeneve përkatëse. Projeksioni administrativ përjashton kodin e episodit, departamentin, vendndodhjen, personelin dhe vlerësimet e brendshme. Qasja profesionale vazhdon të kërkojë marrëdhënien Care në fuqi. Evidenca historike e audituar dhe dokumentet klinike kanë kufij të veçantë qeverisjeje.

### Çështjet e shtyra dhe dorëzimi për P07

Korrigjimet e identitetit ligjor, rakordimi demografik, ndryshimet e deleguara nga personeli dhe verifikimi i kontaktit presin politika përkatëse. Qasja profesionale klinike pas mbylljes, rezultatet e vonuara laboratorike dhe radiologjike, delegimi i korrigjimeve, rikuperimi i jashtëzakonshëm dhe dhënia e historikut klinik kërkojnë vendime të ndara. Afatet institucionale të ruajtjes dhe procedurat e zbulimit të të dhënave mbeten në qeverisjen institucionale.

P07 mund të mbështetet te konteksti profesional i caktimit aktiv të Care, cikli ekzistues Workflow dhe operacionet e kufizuara të ekipit. `patient_assistance_details` ruan përshkrimin në transaksionin e kërkesës dhe nuk ka grante direkte për principalët e aplikacionit. Qasja profesionale në përshkrim kërkon një kontratë të autorizuar të P07 me projeksion dhe kontroll të saj. Lejet e kontaktit dhe historikut vetjak vlejnë vetëm për pacientin e lidhur. P07 kërkon autorizim më vete.

### Matrica P06.02 dhe pranimi i konsoliduar

**P06.02 PASS. P06 i konsoliduar PASS në fushëveprimin inxhinierik lokal të miratuar.** PAT-05 dhe PAT-10 ruajnë përkufizimin nga P06. Vendimet e P06.02 përcaktojnë fushën e implementuar për secilin kriter.

| Kriteri | Statusi lokal | Prova |
| --- | --- | --- |
| PAT-01 | PASS | Regjistrimi Care ruan izolimin e spitalit, unikësinë dhe auditin e aktorit. |
| PAT-02 | PASS | Vetëprofili kalon përmes marrëdhënies ekskluzive të verifikuar. |
| PAT-03 | PASS | Kërkimi profesional përdor filtrat e miratuar, faqosjen dhe RLS. |
| PAT-04 | PASS | Detajet profesionale kërkojnë caktimin Care përkatës në fuqi. |
| PAT-05 · Supported Patient Information Management | PASS | Leximi dhe ndryshimi i telefonit dhe email-it vetjak, me kontroll versioni dhe audit. |
| PAT-06 | PASS | Verifikimi dhe lidhja e llogarisë mbrohen nga rutina e dedikuar identity sync. |
| PAT-07 | PASS | Regjistrimi i episodit kontrollon pacientin, spitalin dhe aktorin. |
| PAT-08 | PASS | Aktivizimi mbetet tranzicion i kontrolluar me evidencë Care. |
| PAT-09 | PASS | Lista dhe alokimi vetjak i episodeve aktuale ruajnë projeksionin e miratuar. |
| PAT-10 · Authorized Encounter History | PASS | Historiku administrativ vetjak përfshin episodet terminale me leje aktuale dhe cursor të lidhur me lidhjen aktive. |
| PAT-11 | PASS | Regresioni verifikon alokimin, unikësinë e okupimit dhe kufijtë e transportit. |
| PAT-12 | PASS | Transferimi kontrollon vendndodhjen e pritur dhe kthen gjendjen në rollback. |
| PAT-13 | PASS | Caktimi verifikon rolin e personelit dhe mjekun përgjegjës unik. |
| PAT-14 | PASS | Ekipi vetjak projekton vetëm përgjegjësitë aktive dhe të vlefshme. |
| PAT-15 | PASS | Asistenca ruan detajin privat dhe idempotencën native Workflow. |
| PAT-16 | PASS | Pacienti i autorizuar lexon përshkrimin dhe progresin e minimizuar. |
| PAT-17 | PASS | Përfundimi dhe anulimi ruajnë mbrojtjet Care, Workflow, transportit dhe domeneve klinike. |
| PAT-18 | PASS | Kaluan provat e izolimit ndërspitalor, revokimit, rolit të dyfishtë dhe rilidhjes. |
| PAT-19 | PASS | Transaksionet, auditi, outbox-i, commit-i dhe rollback-u u provuan në PostgreSQL. |
| PAT-20 | PASS | Kaluan të 1 069 testet dhe u verifikuan të 65 operacionet në artefaktin production. |

### Evidenca e validimit P06.02

| Suita | Para | Shtuar | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit, 20 skedarë | 225 | 3 | 228 | 0 | 0 |
| HTTP E2E, 13 skedarë | 203 | 10 | 213 | 0 | 0 |
| PostgreSQL 18, 23 skedarë | 616 | 12 | 628 | 0 | 0 |
| **Gjithsej** | **1 044** | **25** | **1 069** | **0** | **0** |

Krahasimi i inventarit sipas skedarit, grupit, emrit të testit dhe shumëfishësisë gjeti të 1 044 rastet paraprake. Testet e reja provuan inicializimin pa të dhëna të fabrikuara, përditësimin dhe pastrimin, kërkesat e pavlefshme, revokimin pas guard-it dhe gjatë kyçjes, konfliktet e shkrimeve, rollback-un e auditit, historikun terminal, faqosjen me kohë identike, UTC gjatë ndryshimit sezonal të orës dhe izolimin profesional. [Testet unitare](../../backend/src/modules/patient-management/patient-contracts.spec.ts) · [Testet HTTP](../../backend/test/patient-management.e2e-spec.ts) · [Provat PostgreSQL](../../backend/test/database/patient-management.db-spec.ts)

Në PostgreSQL të izoluar kaluan vendosja e pastër, kalimi 23→24 mbi një bazë të populluar, përsëritja pa migrime në pritje, `prisma migrate diff`, ruajtja e të 23 checksum-eve dhe verifikimi i katalogut, RLS-së dhe privilegjeve. Ekzekutimi nga `dist/main.js` me autentikim HTTPS sintetik verifikoi përgjigje të suksesshme për 27 operacione Care, 30 Workflow dhe 8 bazë, si dhe refuzimet për kontaktin dhe historikun. OpenAPI 3.1.2 kaloi gjenerimin, validimin dhe kontrollin e devijimit. Nga 62 kontratat e mëparshme, 61 ishin identike dhe `GET /hospitals/permissions` shtoi vetëm dy kode të lejuara në enum. [OpenAPI](openapi.json) · [Regjistri i migrimit](database-integration.md#regjistri-i-migrimit-p0602)

Build-i, lint-i, TypeScript-i në backend dhe mobile, Prisma validate dhe generate, katalogu i lejeve dhe inspektimi i 29 lidhjeve transaksionale dolën me kodin 0. Të dy auditimet npm raportuan zero gjetje. Artefakti me 132 varësi runtime vërtetoi `200` për liveness dhe readiness me databazën aktive, `503` për readiness pas ndalimit të saj dhe `404` për rrugët e provës dhe Swagger-in publik.

Politikat e kontaktit dhe historikut administrativ janë të zbatuara dhe të testuara. Korrigjimet ligjore, qasja profesionale klinike pas mbylljes dhe qeverisja e rezultateve të vonuara mbeten të shtyra. Gjurmueshmëria ndaj katalogut të veçantë origjinal mbetet e paverifikuar. Evidenca përfshin vetëm infrastrukturën lokale të izoluar dhe identitete sintetike.
