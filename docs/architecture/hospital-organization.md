# Engineering Package 02.03 — Struktura organizative e spitalit

## Kufiri dhe burimet

P02.03 përdor kërkesat dhe kriteret e pranimit të paketës. Dokumentet lokale të MVP-së përshkruajnë krijimin dhe leximin e kërkesave të pastrimit. Ato nuk përcaktojnë topologjinë fizike, ndarjen e reparteve ose mënyrën e administrimit të shtretërve. Modelet më poshtë përdorin vetëm atributet e nevojshme për identifikim, organizim, lifecycle dhe qasje. Klasifikimi i dhomave është organizativ. Kodet nuk nënkuptojnë proces klinik, okupim ose disponueshmëri.

Skema `hospitalflow_org` mban shtatë tabela strukturore dhe një tabelë auditimi. `hospitalflow.hospitals` mbetet rrënja e spitalit, `hospitalflow_iam` mban autorizimin dhe `hospitalflow_meta` historikun e vetëm të Prisma Migrate. `public.kerkesat_pastrimit` mbetet pjesë e rrjedhës së MVP-së. Migrimi nuk mbjell ndërtesa, dhoma, reparte, shtretër ose departamente.

[Modeli legacy](../../MODELI.md) · [Baza PostgreSQL](database-foundation.md) · [Kontrata IAM](identity-authorization.md)

## Hierarkia dhe kardinaliteti

Struktura fizike është spital → ndërtesë → kat → dhomë → shtrat. Struktura organizative është spital → departament → repart. Një departament mund të funksionojë pa reparte dhe pa dhoma të caktuara. Një dhomë mund të ketë zero ose një caktim organizativ. Caktimi kërkon një departament dhe mund të ketë një repart të atij departamenti. Dhoma është ekskluzive ndaj caktimit në këtë model. Departamenti mund të ketë shumë dhoma në kate dhe ndërtesa të ndryshme. Vendndodhjet e departamentit nxirren nga dhomat, katet dhe ndërtesat; modeli nuk i ruan përsëri këto lidhje.

~~~mermaid
erDiagram
    HOSPITALS ||--o{ BUILDINGS : "zotëron"
    BUILDINGS ||--o{ FLOORS : "përmban"
    FLOORS ||--o{ ROOMS : "përmban"
    ROOMS ||--o{ BEDS : "përmban"
    HOSPITALS ||--o{ DEPARTMENTS : "zotëron"
    DEPARTMENTS ||--o{ WARDS : "përmban"
    ROOMS ||--o| ROOM_ASSIGNMENTS : "ka"
    DEPARTMENTS ||--o{ ROOM_ASSIGNMENTS : "merr"
    WARDS o|--o{ ROOM_ASSIGNMENTS : "merr opsionalisht"
~~~

## Fjalori i databazës

Tabelat strukturore kanë `hospital_id uuid NOT NULL`, `created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` dhe `updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`. Trigger-i i inicializon timestamp-et në krijim dhe ruan `created_at` në përditësim. `updated_at` nuk kthehet prapa. Një CHECK zbaton `created_at <= updated_at`. Gjashtë entitetet kryesore përdorin `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` dhe `status organization_status NOT NULL DEFAULT 'ACTIVE'`. `organization_status` përmban `ACTIVE` dhe `INACTIVE`. Çdo kolonë specifike më poshtë është e detyrueshme, përveç fushave të shënuara si nullable.

| Tabela | Kolonat specifike | FK dhe çelësat unikë |
| --- | --- | --- |
| `buildings` | `code varchar(32)`, `name varchar(160)` | FK `hospital_id → hospitals.id`. UNIQUE `(hospital_id, id)`, `(hospital_id, code)`. |
| `floors` | `building_id uuid`, `floor_number smallint`, `name varchar(160)` | FK kompozit `(hospital_id, building_id) → buildings(hospital_id, id)`. UNIQUE `(hospital_id, id)`, `(hospital_id, building_id, floor_number)`. |
| `departments` | `code varchar(32)`, `name varchar(160)` | FK `hospital_id → hospitals.id`. UNIQUE `(hospital_id, id)`, `(hospital_id, code)`. |
| `wards` | `department_id uuid`, `code varchar(32)`, `name varchar(160)` | FK kompozit te departamenti. UNIQUE `(hospital_id, department_id, id)`, `(hospital_id, department_id, code)`. |
| `rooms` | `floor_id uuid`, `code varchar(32)`, `room_type room_type` | FK kompozit te kati. UNIQUE `(hospital_id, id)`, `(hospital_id, id, room_type)`, `(hospital_id, floor_id, code)`. |
| `beds` | `room_id uuid`, `code varchar(32)`, `room_type room_type DEFAULT 'INPATIENT'` | FK `(hospital_id, room_id, room_type) → rooms(hospital_id, id, room_type)` dhe CHECK `room_type = 'INPATIENT'`. UNIQUE `(hospital_id, room_id, code)`. |
| `room_assignments` | `room_id uuid PRIMARY KEY`, `department_id uuid`, `ward_id uuid NULL` | FK kompozit te dhoma dhe departamenti. FK `(hospital_id, department_id, ward_id) → wards(hospital_id, department_id, id)`. PK kufizon dhomën në një caktim. |
| `organization_events` | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `hospital_id uuid`, `entity varchar(24)`, `entity_id uuid`, `action varchar(8)`, `actor_auth_user_id uuid NULL`, `details jsonb`, `created_at timestamptz(3) DEFAULT CURRENT_TIMESTAMP` | CHECK validon emrin e entitetit, veprimin dhe objektin JSON. Referencat historike ruhen pa FK, që ngjarja të mbetet e lexueshme pas heqjes së caktimit. |

Kodet kanë 1–32 shenja ASCII. Shenja e parë është shkronjë e madhe ose shifër, ndërsa pozicionet e tjera lejojnë edhe `_` dhe `-`. Emrat janë jo bosh, pa hapësira skajore dhe pa shenja kontrolli. Kati përdor numër të nënshkruar. Vlerat negative tregojnë bodrume, `0` përdhesën dhe vlerat pozitive katet sipër. Emri lejon një etiketë lokale të lexueshme.

`room_type` pranon `INPATIENT`, `EXAMINATION`, `EMERGENCY_TREATMENT`, `LABORATORY`, `RADIOLOGY`, `ADMINISTRATIVE`, `STORAGE` dhe `OTHER`. Vetëm dhomat `INPATIENT` pranojnë shtretër në modelin fillestar. FK-ja kompozite mbron edhe nga riklasifikimi i një dhome që ka shtretër. Statuset e gatishmërisë, rezervimit, pastrimit dhe okupimit do të kenë modele të veçanta.

FK-të përdorin `ON DELETE RESTRICT ON UPDATE RESTRICT`. Trigger-i bllokon ndryshimin e `hospital_id`, PK-ve dhe prindërve fizikë ose organizativë. Në caktim, departamenti dhe reparti mund të ndryshojnë së bashku brenda spitalit të dhomës. Fshirja e caktimit ruan ngjarjen e auditit. Tabelat e tjera përdorin lifecycle në rrjedhën runtime. Një entitet joaktiv mbetet i dukshëm për administrim. Rrjedhat e ardhshme operacionale duhet të kërkojnë status aktiv të resursit dhe të prindërve përkatës, krahas rregullave të disponueshmërisë së domenit.

Indekset B-tree krijohen nga PK-të dhe UNIQUE. Shtohen vetëm indeksi `room_assignments(hospital_id, department_id, ward_id)` për lookup dhe kontrollet e referencës në drejtim të kundërt, dhe `organization_events(hospital_id, created_at)` për historikun sipas spitalit dhe kohës. Çelësat unikë kompozitë të prindërve janë objektiva të FK-ve. FK-ja e repartit te caktimi është opsionale dhe përdor MATCH SIMPLE. Departamenti mbetet i detyrueshëm dhe kontrollohet veçmas.

[Definicionet e plota SQL](../../backend/prisma/migrations/20261130130000_create_hospital_organization/migration.sql) · [Modeli Prisma](../../backend/prisma/schema.prisma)

## Lejet, rolet dhe RLS

Migrimi shton gjashtë çifte `organization.<entitet>.read|manage` për `building`, `floor`, `department`, `ward`, `room` dhe `bed`. Leja e trembëdhjetë është `organization.location.assignment.manage`. Ndarja me pika ndjek validimin e katalogut IAM. Numri total bëhet 25 leje dhe 85 hartëzime për 23 role.

| Roli i aplikacionit | Grantet që shtohen |
| --- | --- |
| `HOSPITAL_ADMIN` | Të 13 lejet, vetëm për spitalin e anëtarësisë aktive. |
| `CLEANER`, `CLEANING_SUPERVISOR` | Vetëm `organization.building.read`, `organization.floor.read`, `organization.room.read`. |
| Rolet e tjera, përfshirë platformën dhe `DEPARTMENT_ADMIN` | Asnjë grant i ri. Caktimi i kontekstit në departament kërkon modele dhe rregulla të miratuara. |

| Objekti | SELECT | INSERT / UPDATE | DELETE |
| --- | --- | --- | --- |
| Ndërtesa, kate, departamente, reparte, dhoma, shtretër | Leja specifike `read` | Leja specifike `manage`. INSERT përdor WITH CHECK. UPDATE përdor USING dhe WITH CHECK. | Pa grant ose politikë runtime. |
| Caktimet e dhomave | Kërkon njëkohësisht `room.read` dhe `department.read` | `organization.location.assignment.manage` me WITH CHECK, dhe USING për UPDATE. | USING me `organization.location.assignment.manage`. |
| Ngjarjet organizative | Pa grant ose politikë runtime | Shkruhen nga trigger-i i kontrolluar | Pa grant ose politikë runtime. Trigger-i bllokon UPDATE, DELETE dhe TRUNCATE. |

Të gjitha politikat e autorizimit përdorin `hospitalflow_iam.has_hospital_permission`. Vlerësimi mbështetet në UUID-në e verifikuar, profilin aktiv, spitalin aktiv, anëtarësinë aktive, grantin aktiv dhe lejen. Trigger-at dhe FK-të mbrojnë strukturën edhe ndaj një roli që ka autorizim në dy spitale. Supabase JWT nuk bartet vetvetiu te lidhja PostgreSQL. Backend-i duhet të përdorë identitetin e guard-it në `DatabaseService.transactionAs`, me kontekst vetëm për transaksionin.

| Roli PostgreSQL | Qasja në skemën e organizimit |
| --- | --- |
| Migrator i dedikuar | Zotëron skemën, tabelat, trigger-at dhe funksionet. Mban historikun e migrimeve. |
| `hospitalflow_runtime` | USAGE në skemë, SELECT/INSERT/UPDATE vetëm në tabelat strukturore, DELETE vetëm në caktimet e dhomave. RLS kontrollon lejen për çdo spital. |
| `hospitalflow_identity_sync`, `anon`, `authenticated`, `PUBLIC` | Pa privilegje. Skema mbetet jashtë Supabase Data API. |

Funksioni `record_event` është SECURITY DEFINER me `search_path = pg_catalog, pg_temp`, referenca të kualifikuara dhe EXECUTE të revokuar nga publiku. Trigger-i mund të shkruajë audit edhe kur login-i runtime nuk ka DML në tabelën e ngjarjeve. RLS testohet me role jo-pronare pa BYPASSRLS. [Rregullat e politikave PostgreSQL](https://www.postgresql.org/docs/18/sql-createpolicy.html)

## Auditi, migrimi dhe kriteret e pranimit

`organization_events` mban ngjarjet strukturore dhe ka semantikë të veçantë nga `authorization_events` e IAM. Regjistrohen INSERT, UPDATE dhe DELETE me spital, ID të resursit, aktorin kur konteksti ekziston, kohën dhe metadata të kufizuara për statusin, llojin e dhomës dhe caktimin. Dështimi ose rollback-u anulon ndryshimin dhe ngjarjen. Hartëzimet e lejeve vazhdojnë të auditohen nga IAM. Ndryshimet në DDL nga pronari ose DBA mbeten nën administrim të besuar.

| Kriteri | Evidenca e automatizuar |
| --- | --- |
| Rrënjë e vlefshme dhe identifikues lokalë | Hierarki të vlefshme në dy spitale, kode të ripërdorura mes spitaleve, dublikime të refuzuara brenda scope-it dhe katet -1 e 0. |
| Integritet në databazë | Fëmijë dhe caktime ndërspitalore të refuzuara, e njëjta dhomë me maksimum një caktim, repart vetëm në departamentin e caktuar, prindër të mbrojtur nga fshirja, vetëm dhoma inpatient me shtretër. |
| Qasje e kufizuar | RLS me role jo-pronare, lexim i autorizuar, shkrim lokal, mohim për rol të zakonshëm, status joaktiv dhe spital të huaj. |
| Transaksione dhe konkurrencë | Konflikte unike për ndërtesë, dhomë dhe caktim, rollback i të dhënave dhe auditit, pastrim i kontekstit me pool dhe transaksione paralele. |
| Migrime të riprodhueshme | Tre migrime nga zero, kalim inkremental nga P02.02, ruajtje e dy checksum-eve dhe rreshtave Hospital/IAM, ripërsëritje pa ndryshim. |

`npm run test:db` hap instanca të izoluara PostgreSQL 18, në loopback. Përdor PATH ose `POSTGRES_BIN` për `initdb` dhe `pg_ctl`. Suite verifikon emrin, adresën, portën, versionin dhe rolin përpara Prisma. Migrimi regjistrohet vetëm në historikun ekzistues. Për instalimin inkremental, fixture-i kopjon vetëm dy migrimet e mëparshme në një direktori të përkohshme dhe më pas aplikon historikun e plotë. Historiku i projektit nuk rishkruhet.

Patient Management mund të referojë më vonë dhomat dhe shtretërit me FK të shoqëruara nga `hospital_id` dhe kontrolle të veçanta për lifecycle dhe okupim. Staff Management mund të lidhë profilet ose anëtarësitë me departamente të të njëjtit spital kur miratohen politikat përkatëse. Sinkronizimi real Supabase, autorizimi në departament, pacientët, personeli, rezervimet dhe integrimi i përgjithshëm RBAC mbeten për paketat përkatëse.



## Regjistri përfundimtar

| Komanda | Rezultati | Kodi |
| --- | --- | --- |
| `npm.cmd run build`, `npm.cmd run lint` | Passed | 0 |
| `npm.cmd run test`, `npm.cmd run test:e2e` | Passed, 20/20 unitare dhe 5/5 E2E | 0 |
| `npm.cmd run test:db` me `POSTGRES_BIN` PostgreSQL 18 | Passed, 23/23 baza, 40/40 IAM, 31/31 organizative | 0 |
| `prisma migrate deploy` në testet me Postgres të izoluar | Passed, nga zero, inkremental dhe i përsëritur | 0 |
| `prisma db pull --print` | Passed, introspektoi të tetë modelet e reja | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Passed, pa dallime të modelueshme | 0 |
| `prisma migrate diff --from-config-datasource --to-empty --exit-code` | Kontroll negativ, dallimet e qëllimshme u zbuluan | 2 |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | Passed | 0 |
| `npx.cmd tsc --noEmit --incremental false` në backend, `npx.cmd tsc --noEmit` në mobile | Passed | 0 |
| `npm.cmd run prepare:runtime`, `npm.cmd ci --omit=dev` në artifakt | Passed, moduli Nest dhe klienti i gjeneruar u ngarkuan nga Node | 0 |
| `npm.cmd audit`, `npm.cmd audit --omit=dev` | Passed, zero gjetje në të dyja | 0 |
| `git diff --check`, `git status` | Passed | 0 |

Kontrolli i parë organizativ dha 27/29 me kodin 1. Dy pritje përdornin SQLSTATE 23503 për veprime mbi prindër të referencuar. PostgreSQL 18 ktheu 23001 për RESTRICT, ndërsa 23503 mbeti për referencat e pavlefshme te insert-et. Pas korrigjimit të pritjeve dhe shtimit të provës Prisma për të gjithë hierarkinë dhe të inputeve të pavlefshme, kaluan 31/31 testet organizative.

Kontrollet përdorën PostgreSQL 18 në loopback. Rreshtat Hospital/IAM dhe të dy checksum-et paraprake u ruajtën gjatë kalimit inkremental. SHA-256 e skedarëve të mëparshëm përputhej me atë para editimit. Çdo shkrim konkurrues i dyfishtë prodhoi një sukses dhe një konflikt unik. RLS lejoi administrimin në spitalin e vet, mohoi shkrimin ndërspitalor dhe kufizoi leximin sipas rolit. Rollback-u anuloi të dhënën dhe auditin. Konteksti i identitetit u pastrua edhe kur u ripërdor e njëjta lidhje.
