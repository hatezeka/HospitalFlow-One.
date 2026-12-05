# Engineering Package 02.04 — Baza e pacientëve dhe personelit

## Kërkesat dhe supozimet

Paketa 02.04 përcakton kriteret e regjistrimit, identitetit të përkohshëm, episodeve, vendndodhjeve, okupimit dhe autorizimit. Dokumentet lokale `MODELI.md`, `BISEDAT.md` dhe `HARTA.md` mbulojnë MVP-në e pastrimit. Nuk u gjetën Use Cases të miratuara për verifikimin e identitetit, pranimin, dorëzimin nga ambulanca, kujdesin e deleguar, licencat profesionale ose demografinë. Modeli përdor vetëm të dhënat e domosdoshme për strukturën dhe autorizimin e kërkuar në paketë.

Supozimet e implementimit janë kodi lokal i pacientit si identifikues i vetëm i regjistrit, një lidhje aktive llogarie për pacient, një rekord pacienti aktiv për profil brenda çdo spitali, një vendndodhje aktive për episod dhe një mjek përgjegjës aktiv për ekip. Katër skemat ekzistuese ruajnë përgjegjësitë e tyre. `hospitalflow_care` mban entitetet e reja. Prisma Migrate regjistron të gjithë historikun në `hospitalflow_meta`.

## Identiteti dhe marrëdhëniet

Subjekti Supabase dhe profili IAM ekzistojnë veçmas nga pacienti. Regjistri pranon një pacient `TEMPORARY` me kod të brendshëm të spitalit, pa llogari, emër, datëlindje, numër kombëtar ose kontakt. Personeli regjistrohet duke referuar anëtarësinë ekzistuese të të njëjtit spital. Caktimet e reja kyçin personelin, profilin, anëtarësinë dhe spitalin gjatë kontrollit të statusit aktiv. Statusi i personelit vlerësohet së bashku me statusin IAM, por nuk ndryshon vetvetiu rolet e anëtarësisë.

`hospitalflow_identity_sync` është kufiri i besuar për `verify_patient` dhe `set_patient_account`. Procesi jashtë databazës duhet të verifikojë pacientin dhe profilin përpara thirrjes. SQL kontrollon statuset, njëkohësinë, përkatësinë dhe historikun. Asnjë krahasim sipas emrit ose email-it nuk lidh llogari. Një pacient i verifikuar mund të ketë zero ose një lidhje aktive. Një profil mund të lidhet me pacientë në spitale të ndryshme përmes vendimeve të veçanta dhe mund të lexojë vetëm rekordet e lidhura. Revokimi mbyll lidhjen. Verifikimi dhe lidhja ruhen në audit me login-in e besuar dhe kohën. Workflow i verifikimit real, provat e identitetit, korrigjimi i një verifikimi të gabuar dhe pajtimi i rekordeve presin kërkesa dhe autorizim të veçantë.

Specializimet, kategoritë profesionale, licencat, kontaktet dhe kujdestarët mbeten të shtyra. `PHYSICIAN` dhe `NURSE` janë detyra kontekstuale në ekip dhe nuk provojnë licencim. Kur të miratohet katalogu i specializimeve, ai lidhet me personelin përmes një tabele historike dhe verifikimi të veçantë. Specializimi nuk krijon leje IAM.

~~~mermaid
erDiagram
    HOSPITALS ||--o{ PATIENTS : "zotëron"
    PATIENTS ||--o{ PATIENT_ACCOUNT_LINKS : "historik"
    APPLICATION_PROFILES ||--o{ PATIENT_ACCOUNT_LINKS : "lidh"
    HOSPITAL_MEMBERSHIPS ||--o| STAFF : "identifikon"
    STAFF ||--o{ STAFF_DEPARTMENT_ASSIGNMENTS : "caktohet"
    DEPARTMENTS ||--o{ STAFF_DEPARTMENT_ASSIGNMENTS : "pranon"
    WARDS o|--o{ STAFF_DEPARTMENT_ASSIGNMENTS : "opsional"
    PATIENTS ||--o{ ENCOUNTERS : "ka"
    STAFF ||--o{ ENCOUNTERS : "regjistron"
    ENCOUNTERS ||--o{ ENCOUNTER_LOCATIONS : "historik"
    DEPARTMENTS o|--o{ ENCOUNTER_LOCATIONS : "kontekst"
    WARDS o|--o{ ENCOUNTER_LOCATIONS : "kontekst"
    ROOMS o|--o{ ENCOUNTER_LOCATIONS : "kontekst"
    BEDS o|--o{ ENCOUNTER_LOCATIONS : "okupim"
    ENCOUNTERS ||--o{ CARE_TEAM_ASSIGNMENTS : "ka"
    STAFF ||--o{ CARE_TEAM_ASSIGNMENTS : "shërben"
~~~

## Fjalori dhe integriteti

Çdo tabelë e re ka `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` dhe `hospital_id uuid NOT NULL`. Kohët janë `timestamptz(3)`, me `CURRENT_TIMESTAMP` si parazgjedhje për krijim, përditësim, hapje dhe fillim. Çdo kolonë në tabelën më poshtë është `NOT NULL`, përveç shenjës `?`. Kodet `varchar(32)` lejojnë 1–32 shenja ASCII kanonike dhe nuk marrin identitet nga ofruesi. Timestamp-et e mbylljes nuk mund t'i paraprijnë hapjes.

| Entiteti | Kolonat specifike | Çelësat, referencat dhe kufizimet |
| --- | --- | --- |
| `patients` | `record_code varchar(32)`, `identity_status identity_status DEFAULT TEMPORARY`, `status registry_status DEFAULT ACTIVE`, `verified_at?`, `created_at`, `updated_at` | FK te spitali, UNIQUE `(hospital_id,id)` dhe `(hospital_id,record_code)`. CHECK mbi kodin, rendin e kohës dhe përputhjen e `VERIFIED` me timestamp-in e verifikimit. |
| `patient_account_links` | `patient_id uuid`, `profile_id uuid`, `started_at`, `ended_at?` | FK kompozit te pacienti, FK te profili global IAM. Dy indekse unike të pjesshme mbrojnë një lidhje aktive për pacient dhe një lidhje për profil/spital. |
| `staff` | `membership_id uuid`, `staff_code varchar(32)`, `status registry_status DEFAULT ACTIVE`, `created_at`, `updated_at` | FK kompozit te anëtarësia. UNIQUE `(hospital_id,id)`, `(hospital_id,membership_id)`, `(hospital_id,staff_code)`. |
| `staff_department_assignments` | `staff_id uuid`, `department_id uuid`, `ward_id? uuid`, `started_at`, `ended_at?` | FK kompozitë te personeli, departamenti dhe reparti i atij departamenti. Indeks unik i pjesshëm me `NULLS NOT DISTINCT` për kombinimin aktiv personel/departament/repart. |
| `encounters` | `patient_id uuid`, `registered_by_staff_id uuid`, `encounter_code varchar(32)`, `encounter_type encounter_type`, `status encounter_status DEFAULT REGISTERED`, `opened_at`, `closed_at?`, `updated_at` | FK kompozitë te pacienti dhe personeli. UNIQUE `(hospital_id,id)` dhe `(hospital_id,encounter_code)`. CHECK për kohën dhe konsistencën e statusit terminal. |
| `encounter_locations` | `encounter_id uuid`, `department_id? uuid`, `ward_id? uuid`, `room_id? uuid`, `bed_id? uuid`, `started_at`, `ended_at?` | FK kompozitë te episodi, departamenti, reparti, dhoma dhe shtrati. Kërkohet departament ose dhomë. Reparti kërkon departament. Shtrati kërkon dhomë dhe duhet t'i përkasë asaj. Dy indekse unike të pjesshme mbrojnë episodin dhe shtratin aktiv. |
| `care_team_assignments` | `encounter_id uuid`, `staff_id uuid`, `kind care_team_kind`, `started_at`, `ended_at?` | FK kompozitë te episodi dhe personeli. Indekse unike të pjesshme për personelin aktiv për episod dhe për një mjek përgjegjës aktiv për episod. |
| `care_events` | `entity varchar(32)`, `entity_id uuid`, `action varchar(8)`, `actor_auth_user_id? uuid`, `details jsonb`, `created_at` | CHECK për entitetet, operacionet dhe objektin JSON. Identifikuesit historikë ruhen pa FK. Indeks `(hospital_id,created_at)`. |

Çelësat ekzistues `hospital_memberships(hospital_id,id)` dhe `beds(hospital_id,room_id,id)` marrin UNIQUE shtesë si objektiva FK. FK-të përdorin `ON DELETE RESTRICT ON UPDATE RESTRICT`. Indekset me prefiksin tenant mbështesin lookup dhe verifikimet e FK-ve. Çelësat e identitetit, pronësisë dhe prindërve janë të pandryshueshëm. Intervalet mund të mbyllen një herë. Trigger-at bllokojnë DELETE dhe TRUNCATE të tabelave të mbrojtura. [Definicionet SQL](../../backend/prisma/migrations/20261130140000_create_patient_staff_foundation/migration.sql) · [Modeli Prisma](../../backend/prisma/schema.prisma)

## Lifecycle, vendndodhja dhe transferimi

Episodi është `OUTPATIENT`, `INPATIENT` ose `EMERGENCY`. Lind `REGISTERED`, kalon në `ACTIVE` ose `CANCELLED`, dhe nga `ACTIVE` kalon në `COMPLETED` ose `CANCELLED`. Statuset terminale janë përfundimtare. Tranzicioni terminal kërkon mbylljen e vendndodhjes dhe mbyll ekipin në të njëjtin transaksion. Episodet ambulatore ose emergjente mund të ekzistojnë pa shtrat dhe me identitet të përkohshëm. Asnjë episod nuk krijon diagnozë ose trajtim.

`encounter_locations` është burimi i vetëm për vendndodhjen. Një rresht me shtrat është okupim. Kur ka dhomë, departamenti dhe reparti vijnë nga `room_assignments` dhe ruhen si snapshot historik. Vetëm një rresht aktiv lejohet për episod dhe një okupim aktiv për shtrat. Krijimi kontrollon episodin, pacientin, spitalin, shtratin, dhomën, katin, ndërtesën dhe departamentin ose repartin kur zbatohen. Snapshot-i nuk rishkruhet kur ndryshon organizimi i dhomës.

`move_encounter` merr identifikuesin e pritshëm të vendndodhjes së hapur. `NULL` përfaqëson mungesën e vendndodhjes. Funksioni bllokon episodin dhe shtretërit e përfshirë sipas çelësit, refuzon kërkesën e vjetruar me SQLSTATE `40001` dhe zgjedh kufirin kohor nga koha e databazës dhe historiku përkatës. Mbyllja e rreshtit të vjetër dhe krijimi i rreshtit të ri përdorin të njëjtin kufi. Nëse shtrati i ri është zënë ose nuk kalon kufizimet, rollback-u ruan caktimin e vjetër. Të gjitha objektivat NULL mbyllin vendndodhjen aktuale. Intervalet e rutinës janë gjysmë të hapura dhe rutina serializon marrjen dhe lirimin e të njëjtit shtrat. Indekset e pjesshme mbrojnë invariantet e okupimit aktiv në të gjitha shkrimet. Nuk ka përjashtim të përgjithshëm për importe të privilegjuara të intervaleve historike. Shkrime të tilla kërkojnë workflow dhe verifikim më vete. Lirimi nuk ndryshon lifecycle-in, pastërtinë ose gatishmërinë e dhomës.

[Indekset e pjesshme PostgreSQL](https://www.postgresql.org/docs/18/indexes-partial.html) · [Bllokimet PostgreSQL](https://www.postgresql.org/docs/18/explicit-locking.html)

## Matrica dhe kufijtë e autorizimit

Paketa shton 11 leje dhe 22 hartëzime, për gjithsej 36 leje dhe 107 hartëzime. Ato përdorin të njëjtin evaluator IAM. Regjistrimi administrativ kthen identifikuesin e krijuar. Diagnostika e gabimeve PostgreSQL duhet të përkthehet në mesazhe të sigurta para ekspozimit në HTTP. Kërkimet dhe pajtimi i identiteteve nuk janë funksione të kësaj pakete.

| Leja | Rolet që e marrin |
| --- | --- |
| `patient.record.create` | `HOSPITAL_ADMIN`, `RECEPTIONIST` |
| `staff.record.manage` | `HOSPITAL_ADMIN` |
| `staff.department.assignment.manage` | `HOSPITAL_ADMIN` |
| `encounter.create` | `RECEPTIONIST` |
| `care.team.assignment.manage` | `RECEPTIONIST`, `DOCTOR`, `HEAD_NURSE` |
| `encounter.lifecycle.manage` | `DOCTOR` |
| `encounter.location.manage` | `DOCTOR`, `NURSE`, `HEAD_NURSE` |
| `patient.record.read.assigned` | `DOCTOR`, `NURSE`, `HEAD_NURSE` |
| `encounter.read.assigned` | `DOCTOR`, `NURSE`, `HEAD_NURSE` |
| `staff.record.read` | `HOSPITAL_ADMIN` |
| `bed.assignment.manage` | `DOCTOR`, `NURSE`, `HEAD_NURSE` |

| Operacioni | Kushti kontekstual |
| --- | --- |
| Leximi vetjak i pacientit | Profil aktiv dhe lidhje individuale aktive me pacient të verifikuar në spital aktiv. |
| Leximi klinik | Leja konkrete IAM, personel aktiv, roli i përshtatshëm aktiv dhe detyrë aktive në ekipin e një episodi aktiv ose të regjistruar të pacientit. Departamenti vetëm nuk jep qasje. |
| Regjistrimi i episodit | Personeli aktiv me lejen e pranimit dhe pacienti i të njëjtit spital. |
| Caktimi në ekip | Regjistruesi i episodit të regjistruar me lejen përkatëse, ose anëtar aktiv i ekipit me leje. Vetëcaktimi refuzohet. Mjeku kërkon rolin DOCTOR, infermieria NURSE ose HEAD_NURSE. |
| Tranzicioni dhe zhvendosja | Leja përkatëse plus ekipi aktiv. Caktimi, transferimi dhe lirimi i shtratit kërkojnë edhe lejen e shtratit. |
| Administrimi i personelit | Leje e ngushtë spitalore. As regjistrimi i personelit, as caktimi në departament, nuk krijojnë role ose qasje klinike. |

| Roli i databazës | Privilegjet dhe RLS |
| --- | --- |
| Migratori i dedikuar | Pronësi e objekteve dhe historikut. Funksionet e mbrojtura përdorin pronësinë për operacione të dokumentuara. |
| `hospitalflow_runtime` | USAGE në skemë dhe SELECT për pacientët, personelin, caktimet e personelit, episodet, vendndodhjet dhe ekipet me RLS. INSERT/UPDATE të drejtpërdrejta refuzohen edhe nga politika restriktive me WITH CHECK. Shkrimet kalojnë në funksionet e ngushta me parametra. |
| `hospitalflow_identity_sync` | USAGE dhe EXECUTE vetëm për verifikim e lidhje të kontrolluar në skemën Care. |
| `anon`, `authenticated`, `PUBLIC` | Pa grante në skemë. Lidhjet e llogarive dhe auditimi janë privatë. |

Të tetë tabelat kanë RLS. Funksionet SECURITY DEFINER përdorin `search_path = pg_catalog, pg_temp`, referenca të kualifikuara, parametra dhe EXECUTE të revokuar nga PUBLIC. Identiteti nga Supabase verifikohet nga backend-i dhe vendoset vetëm për transaksionin me `transactionAs`. Kredencialet e runtime-it dhe sinkronizimit nuk u jepen klientëve. Një variabël PostgreSQL nuk verifikon vetë një token. Integrimi i gjerë RBAC dhe sinkronizimi live kërkojnë paketë të veçantë.

## Auditimi dhe gjurmueshmëria

Trigger-at ruajnë veprimin, spitalin, entitetin, identitetin e resursit, kohën, aktorin kur është në kontekst dhe login-in e besuar. Metadata kufizohet te statuset, verifikimi, mbyllja dhe identifikuesi i transaksionit. Lidhja dhe zgjidhja e llogarisë, personeli, caktimet, episodet, ndryshimi i vendndodhjes, okupimi dhe ekipi gjurmohen në transaksionin e operacionit. Transferimi lidh dy ngjarje me të njëjtin identifikues transaksioni. Auditimi IAM vazhdon të mbulojë hartëzimet e reja. DBA dhe pronari i DDL-së mbeten kufi i besuar për rikuperimin.

| Kërkesa e paketës | Evidenca |
| --- | --- |
| Pacient i përkohshëm, regjistrim pa llogari dhe verifikim | Teste për krijim, kod lokal unik, mohimin e lidhjes para verifikimit, lidhjen e autorizuar dhe humbjen e qasjes pas revokimit. |
| Personel dhe departamente | FK kompozit, unik për anëtarësinë, parandalim i caktimeve të dyfishta dhe joaktive, histori e ruajtur. |
| Episode dhe vendndodhje | Teste për ambulatore/emergjente pa shtrat, status terminal, kohë të pavlefshme, snapshot organizativ dhe referenca të huaja. |
| Okupim dhe transferim | Indekse të pjesshme, ekspozim i kufizuar, konkurrencë për shtrat dhe episod, rollback pas transferimit të dështuar. |
| Qasje dhe ekip | Teste me role jo-pronare për kontekst, identitet të munguar, largim nga ekipi, profile/role joaktive dhe kufij ndërspitalorë. |
| Historia | Instalimi i pastër, migrimi inkremental nga P02.03, checksum-et dhe mostrat Hospital/IAM/Org, ripërsëritja pa ndryshim. |

`npm run test:db` kërkon `initdb` dhe `pg_ctl` PostgreSQL 18 në PATH ose `POSTGRES_BIN`. Fixture-i krijon databazë të veçantë në loopback, verifikon objektivin përpara migrimit dhe e fik në fund. P02.05 Shared Workflow Engine mund të referojë pacientin, episodin dhe personelin me FK të përfshira në tenant. Detyrat nuk duhet të marrin autoritet vetëm nga ekzistenca e një lidhjeje me pacientin ose departamentin.



## Rezultati i verifikimit

| Komanda | Rezultati | Kodi |
| --- | --- | --- |
| `npm.cmd run build`, `npm.cmd run lint` | Passed | 0 |
| `npm.cmd run test`, `npm.cmd run test:e2e` | 20/20 unitare dhe 5/5 E2E | 0 |
| `npm.cmd run test:db` me `POSTGRES_BIN` PostgreSQL 18 | 23/23 bazë, 40/40 IAM, 31/31 organizim, 19/19 Care | 0 |
| `prisma migrate deploy` brenda testit | Katër migrime nga zero, vendosja inkrementale dhe përsëritja | 0 |
| `prisma db pull --print` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Tetë modelet u introspektuan dhe nuk pati dallime të modelueshme | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run prisma:generate` | Passed | 0 |
| `npx.cmd tsc --noEmit --incremental false` në backend dhe `npx.cmd tsc --noEmit` në mobile | Passed | 0 |
| `npm.cmd run prepare:runtime` dhe `npm.cmd ci --omit=dev` në artifakt | Passed, importet e modulit Nest dhe klientit Prisma u verifikuan me Node | 0 |
| `npm.cmd audit` dhe `npm.cmd audit --omit=dev` | Zero gjetje | 0 |
| `git diff --check` dhe `git status` | Passed | 0 |

Në ekzekutimin fillestar të suite të databazës kaluan 111 nga 112 teste me kodin 1. Filtri tekstual i katalogut humbi dy predikate me kllapa shtesë. Kontrolli u korrigjua për të inspektuar indekset unike të pjesshme dhe të vlefshme në pg_index. U shtua edhe prova që RLS refuzon INSERT të drejtpërdrejtë kur roli runtime merr përkohësisht grant të tabelës. Ekzekutimi përfundimtar dha 113/113 teste të databazës dhe 138/138 gjithsej.

Indekset e pjesshme, RLS, privilegjet, tenant-i, rollback-u dhe konkurrenca u kontrolluan veçmas kundrejt PostgreSQL. Përputhshmëria e modelit Prisma mbulon strukturën që Prisma mund të përfaqësojë. Të tre checksum-et paraprake u ruajtën gjatë migrimit inkremental dhe në skedarët lokalë. Testet përdorën vetëm rekorde sintetike.


## P03.05.01 — Lidhja vetjake dhe qasja profesionale

`hospitalflow_care.own_verified_patient_context(target_hospital uuid, target_patient uuid)` kthen `TABLE(patient_id uuid)`. Funksioni përdor subjektin lokal të transaksionit përmes `own_active_hospital_memberships` dhe lejen ekzistuese `identity.membership.read.self`. Për të kthyer UUID-në kërkon pacient aktiv dhe të verifikuar dhe lidhje aktive me profilin e anëtarësisë së zgjedhur. Adapteri `CareContextService.readPatient` përdor vetëm këtë kontratë. `readEncounter` ruan RLS dhe `can_care` për prindin pacient, episodin dhe ekipin përkatës.

Identiteti vetjak dhe caktimi Care testohen me të njëjtin subjekt. Revokimi i lidhjes vetjake lë në fuqi qasjen e pavarur profesionale. Përfundimi i caktimit Care lë në fuqi lidhjen vetjake. Verifikimi dhe ndryshimi i lidhjeve vazhdojnë përmes kontratave ekzistuese të principalit sync. [Kufiri transaksional dhe provat](contextual-authorization-rls.md#kufizimi-historik-dhe-korrigjimi-i-ctx-02)
