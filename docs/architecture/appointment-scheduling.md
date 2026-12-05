# Menaxhimi i vizitave në databazë — P02.07

P02.07 lidh katalogun e mjekëve, oraret dhe rezervimet me identitetin ekzistues të spitalit. Pacienti me llogari të verifikuar mund të rezervojë për vete. Recepsioni i caktuar në departament mund të rezervojë edhe për pacientë me rekord të përkohshëm. Mjeku administron orarin e vet dhe ekzekuton vizitat ku është ofruesi i caktuar. Rezervimi, mbërritja, fillimi dhe përfundimi i konsultës kanë gjendje të veçanta.

`hospitalflow_appointments` zotëron rezervimet dhe planifikimin. `hospitalflow_care` shton katalogun e specializimeve dhe caktimet e stafit. `hospitalflow_workflow` vazhdon të mbajë auditin, idempotencën dhe outbox-in. Migrimi shton mbështetje për ngjarje vizitash në të njëjtin regjistër pa u kërkuar një kërkesë workflow. Zgjerimi `btree_gist` instalohet në `hospitalflow_extensions` për dy kufizimet GiST. Historiku i migrimeve mbetet në `hospitalflow_meta`. [Migrimi i plotë me DDL, kufizimet, funksionet dhe grantet](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql).

## Kërkesat dhe supozimet

Kërkesa P02.07 autorizon vetëshërbimin, rezervimin nga recepsioni, disponueshmërinë, lifecycle-in dhe listën e pritjes. Dokumentet lokale `MODELI.md`, `BISEDAT.md` dhe `HARTA.md` mbulojnë MVP-në e pastrimit. Për vizitat, gjurmueshmëria përdor shkronjat e detyrave të P02.07, të cilat janë identifikuesit e disponueshëm.

| Vendimi i implementimit | Zbatimi i kufizuar |
| --- | --- |
| Fusha e kalendarit | Çdo ofrues përfaqëson një rekord ekzistues stafi në një spital. Kufizimi i mbivendosjes përfshin të gjitha departamentet e atij ofruesi në spital. Identiteti i përbashkët i mjekëve mes spitaleve dhe përplasjet e pacientëve mes ofruesve presin kërkesa të veçanta. |
| Departamenti dhe specializimi | Çdo tip ka një departament. Specializimi është opsional sipas tipit. Orari zbatohet për departamentin. Dhomat dhe turnet e punës presin rregullat e shpërndarjes së burimeve. |
| Konfirmimi | Tipi mund të rezervojë direkt si `CONFIRMED` ose të krijojë `REQUESTED` me mbajtje të përkohshme deri në 15 minuta dhe maksimumi deri në fillimin e vizitës. |
| Mbërritja | Recepsioni regjistron check-in nga 30 minuta përpara fillimit deri para fundit të intervalit. Recepsioni i departamentit mund të anulojë një vizitë të regjistruar në mbërritje deri në nisje. Kjo ruan gjurmën e check-in. |
| Orari i konsultës | Mjeku mund të nisë pas kohës së planifikuar nëse check-in është regjistruar. Një ofrues mund të ketë vetëm një konsultë `IN_PROGRESS`. Përfundimi kryhet shprehimisht nga mjeku i caktuar. |
| Ricaktimi | Rezervimi origjinal bëhet `RESCHEDULED`. Zëvendësimi ruan pacientin dhe tipin, përdor orën e re, mjekun e përzgjedhur dhe konfigurimin aktual të tipit. |
| Lista e pritjes | Një regjistrim `WAITING` për pacient dhe tip në spital. Data e fundit është ekskluzive. Regjistrimet ruhen deri në tërheqje dhe mund të renditen sipas `created_at,id`. Oferta dhe përparësia klinike presin specifikim. |

## Marrëdhëniet

```mermaid
erDiagram
    HOSPITAL ||--o{ SPECIALIZATION : katalog
    STAFF ||--o{ STAFF_SPECIALIZATION : profesioni
    SPECIALIZATION ||--o{ STAFF_SPECIALIZATION : detaj
    STAFF ||--o| PROVIDER : identifikuesi_i_rezervimit
    DEPARTMENT ||--o{ APPOINTMENT_TYPE : ofron
    SPECIALIZATION |o--o{ APPOINTMENT_TYPE : kerkese
    PROVIDER ||--o{ WORKING_SCHEDULE : orari
    DEPARTMENT ||--o{ WORKING_SCHEDULE : zbaton
    HOSPITAL ||--o{ SCHEDULE_EXCEPTION : kalendari
    PROVIDER |o--o{ SCHEDULE_EXCEPTION : perjashtimi
    DEPARTMENT |o--o{ SCHEDULE_EXCEPTION : disponueshmeri_shtese
    PROVIDER ||--o{ APPOINTMENT : vizita
    PATIENT ||--o{ APPOINTMENT : pacienti
    APPOINTMENT_TYPE ||--o{ APPOINTMENT : tipi
    HOSPITAL_MEMBERSHIP ||--o{ APPOINTMENT : autori
    APPOINTMENT |o--o| APPOINTMENT : zevendesimi
    PATIENT ||--o{ WAITING_ENTRY : pritja
    APPOINTMENT_TYPE ||--o{ WAITING_ENTRY : kerkesa
    PROVIDER |o--o{ WAITING_ENTRY : preferenca
    HOSPITAL ||--o| SCHEDULING_REVISION : serializimi
    AUDIT_EVENT ||--o| OUTBOX_MESSAGE : njoftim_i_pergatitur
```

## Fjalori i të dhënave

Identifikuesit janë `uuid`. PK-të `id` kanë default `gen_random_uuid()`. Kolonat kohore janë `timestamptz(3)`, përveç datave lokale `date`. Kolonat `created_at`, `updated_at` dhe `assigned_at` kanë default `CURRENT_TIMESTAMP`. Kolonat janë `NOT NULL` përveç atyre me `?` në tabelë. Kolonat `version` janë `integer DEFAULT 0` dhe jonegative. FK-të përdorin `ON UPDATE RESTRICT ON DELETE RESTRICT`.

| Tabela | Kolonat dhe çelësi parësor | Marrëdhëniet dhe kufizimet |
| --- | --- | --- |
| `hospitalflow_care.professional_specializations` | `id` PK, `hospital_id`, `code varchar(32)`, `name varchar(120)`, `active boolean DEFAULT true`, `version`, `created_at`, `updated_at` | FK te spitali, unike `(hospital_id,id)` dhe `(hospital_id,code)`. Kodi i qëndrueshëm dhe emri pa hapësira anësore ose karaktere kontrolli. |
| `hospitalflow_care.staff_specializations` | `id` PK, `hospital_id`, `staff_id`, `specialization_id`, `assigned_at`, `ended_at?` | FK te stafi dhe specializimi me `hospital_id`. Indeks unik i pjesshëm për caktimin e hapur. Mbyllja një herë ruan historinë. |
| `providers` | `id` PK, `hospital_id`, `staff_id`, `public_name varchar(120)`, `enabled boolean DEFAULT true`, `version`, `created_at`, `updated_at` | FK te `staff(hospital_id,id)`, unike `(hospital_id,id)` dhe `(hospital_id,staff_id)`. Emri publik vendoset në katalogun e vizitave. |
| `appointment_types` | `id` PK, `hospital_id`, `department_id`, `specialization_id?`, `code varchar(32)`, `name varchar(120)`, `duration_minutes integer`, `requires_confirmation boolean DEFAULT false`, `active boolean DEFAULT true`, `version`, `created_at`, `updated_at` | FK te departamenti dhe specializimi me spital. Unike `(hospital_id,code)` dhe `(hospital_id,department_id,id)`. Kohëzgjatja është 5–480 minuta të plota. |
| `working_schedules` | `id` PK, `hospital_id`, `provider_id`, `department_id`, `weekday integer`, `start_minute integer`, `end_minute integer`, `valid_from date`, `valid_until date`, `created_at`, `retired_at?` | FK te ofruesi dhe departamenti me spital. Dita ISO 1–7. Minutat brenda 0–1440 me fillim më të vogël se fundi dhe data të fundme. GiST përjashton mbivendosjen e intervaleve aktive për të njëjtin ofrues, ditë ISO dhe periudhë. |
| `schedule_exceptions` | `id` PK, `hospital_id`, `provider_id?`, `department_id?`, `kind exception_kind`, `starts_at`, `ends_at`, `created_at`, `retired_at?` | FK te spitali, ofruesi dhe departamenti me spital. `UNAVAILABLE` është për ofruesin ose gjithë spitalin, pa departament. `ADDITIONAL` kërkon ofrues dhe departament. Interval absolut i fundëm me gjatësi pozitive. |
| `appointments` | `id` PK, `hospital_id`, `patient_id`, `provider_id`, `department_id`, `appointment_type_id`, `originator_membership_id`, `rescheduled_from_id?`, `starts_at`, `ends_at`, `duration_minutes integer`, `time_zone varchar(64)`, `status appointment_status`, `hold_until?`, `reason change_reason?`, `checked_in_at?`, `started_at?`, `finished_at?`, `version`, `created_at`, `updated_at` | FK kompozite te pacienti, ofruesi, tipi sipas departamentit, anëtarësia e autorit dhe rezervimi paraprak me të njëjtin pacient. Unike `(hospital_id,patient_id,id)` dhe `rescheduled_from_id`. Kontrollon ditët absolute, kohëzgjatjen e ruajtur, mbajtjen, arsyen dhe rendin e timestamp-eve. GiST përjashton intervalet aktive të ofruesit. |
| `waiting_entries` | `id` PK, `hospital_id`, `department_id`, `patient_id`, `appointment_type_id`, `preferred_provider_id?`, `originator_membership_id`, `valid_from date`, `valid_until date`, `status waiting_status DEFAULT WAITING`, `version`, `created_at`, `updated_at` | FK me spital te pacienti, tipi sipas departamentit, ofruesi i preferuar dhe anëtarësia. Gjendjet `WAITING` dhe `WITHDRAWN`. Indeks unik i pjesshëm për `(hospital_id,patient_id,appointment_type_id)` në `WAITING`. |
| `scheduling_revisions` | `hospital_id` PK, `revision bigint DEFAULT 0` | FK te spitali. Rreshti i brendshëm për serializimin, me version jonegativ. |

Indekset B-tree mbulojnë kërkimin sipas spitalit, ofruesit, fillimit, departamentit, tipit, specializimit dhe anëtarësisë së autorit. Lista e pritjes ka indeks për pacientin dhe renditjen departament–tip–kohë–ID. Regjistri i auditit shton indeksin `(hospital_id,resource_id,created_at)`. Indeksi unik i pjesshëm `appointments_one_consultation_per_provider` mbron konsultat `IN_PROGRESS`. Prisma modelon kolonat, FK-të, çelësat dhe indekset e zakonshme. Migrimi SQL mban kontrollet PostgreSQL, dy përjashtimet GiST, indekset e pjesshme, trigger-at dhe RLS.

## Zona kohore dhe disponueshmëria

Orari periodik përdor orën lokale të spitalit, ditën ISO të javës dhe intervalin e datave `[valid_from,valid_until)`. Minuta 1440 është fundi i ditës. Një orar periodik mbaron brenda të njëjtës ditë lokale. Rezervimet dhe përjashtimet ruajnë instancat absolute me saktësi milisekonde. Rezervimi ruan edhe zonën IANA në kohën kur u krijua. Një ndryshim i zonës së spitalit prek përllogaritjet e ardhshme. Kohët e rezervuara dhe zona e ruajtur në to mbeten pjesë e historikut.

Funksionet pranojnë ISO 8601 me `Z` ose me offset të shprehur që përputhet me zonën e spitalit në atë çast. Kontrolli i kthimit nga instanca absolute në orën lokale refuzon kohën e paqenë gjatë kalimit pranveror. Në orën e përsëritur të vjeshtës, dy offset-e të vlefshme tregojnë dy instanca të ndryshme. Çdo interval që kalon ndryshimin e offset-it përjashtohet nga kandidaturat. [Sjellja e konvertimit të PostgreSQL 18 në kufijtë DST](https://www.postgresql.org/docs/18/datetime-invalid-input.html).

`availability(h,provider,type,from,to)` kthen vetëm fillimet dhe fundet. Kufiri është 31 ditë për një ofrues dhe një tip. Llogaritja nis nga instanca absolute në rrjetën 5-minutëshe dhe kontrollon kohëzgjatjen e tipit, orarin efektiv ose intervalin shtesë, përjashtimet bllokuese, eligibility-n dhe rezervimet aktive. Përjashtimet `UNAVAILABLE` të spitalit ose mjekut kanë përparësi ndaj orarit dhe dritareve `ADDITIONAL`. Rezervimi ekzekuton të njëjtin kontroll brenda transaksionit. Intervalet gjysmë të hapura `[start,end)` lejojnë afërsi në kufi. [Intervalet dhe kufizimet e përjashtimit në PostgreSQL 18](https://www.postgresql.org/docs/18/rangetypes.html).

Tërheqja e orarit dhe përjashtimeve që shtojnë disponueshmëri refuzohet kur prek rezervime aktive aktuale ose të ardhshme. Krijimi i `UNAVAILABLE` refuzohet nëse prek një rezervim aktiv në fushën e tij. Orari i ri krijohet si rresht i ri. Marrëdhëniet dhe orët e rezervimeve ekzistuese mbeten në historik. Provider, tipat dhe specializimet çaktivizohen me veprime eksplicite të katalogut.

## Privilegjet dhe konteksti

| Roli spitalor | Lejet e reja | Kufijtë |
| --- | --- | --- |
| `PATIENT` | `appointment.directory.read`, `appointment.availability.read`, `appointment.booking.create.self`, `appointment.booking.read.self`, `appointment.booking.cancel.self`, `appointment.booking.reschedule.self`, `appointment.waiting.manage.self` | Profil dhe anëtarësi aktive. Rekord pacienti aktiv e `VERIFIED` me lidhje aktive. Historiku, rezervimet dhe pritja vetëm për vete. |
| `RECEPTIONIST` | `appointment.directory.read`, `appointment.availability.read`, `appointment.booking.create.assisted`, `appointment.booking.read.reception`, `appointment.booking.confirm`, `appointment.booking.cancel.manage`, `appointment.booking.reschedule.manage`, `appointment.waiting.manage`, `appointment.check.in`, `appointment.no.show` | Staf aktiv në departamentin e operacionit. Leximi mbulon të dhënat e rezervimit dhe pritjes në atë departament. |
| `DOCTOR` | `appointment.availability.read`, `appointment.schedule.manage.self`, `appointment.booking.read.assigned`, `appointment.execute` | Vetëm ofruesi që lidhet me stafin aktual dhe departamentin ku ai është i caktuar. Autorizimi për kartelat e pacientëve vazhdon sipas P02.04. |
| `HOSPITAL_ADMIN` | `appointment.catalog.manage`, `appointment.schedule.manage` | Konfigurimi i katalogut, orareve dhe mbylljeve spitalore. Leximi klinik, rezervimi dhe historiku i pacientëve kërkojnë kontekstet e roleve më sipër. |

Katalogu kërkon aktivizim të shprehur të ofruesit, status aktiv të spitalit, profilit, anëtarësisë dhe stafit, rol efektiv `DOCTOR`, caktim aktiv në departament ose repart dhe specializimin e kërkuar nga tipi. Specializimi nuk shton grant IAM ose provë license. Drejtoria kthen ID-në publike të rezervimit, emrin e katalogut, departamentin dhe kodet e specializimit. Caktimi i stafit, profili dhe kontaktet private mbeten në skemat përkatëse.

| Roli në PostgreSQL | Qasja |
| --- | --- |
| Pronari i migrimeve | DDL, helper-at e brendshëm dhe operacionet e siguruara nga konteksti. Trigger-at ruajnë integritetin dhe historikun. |
| `hospitalflow_runtime` | `USAGE` në skemë, `EXECUTE` vetëm në kontratat dhe predikatet e lejuara. SELECT mbi kolonat e lejuara të `appointments` dhe `waiting_entries`, me RLS. Fshihet anëtarësia e autorit. |
| `anon`, `authenticated`, `hospitalflow_identity_sync`, `PUBLIC` | Politikë dhe grante klinike me mohim të parazgjedhur. |

RLS është aktiv në nëntë tabelat. `appointments_read` zbaton pacientin, recepsionin sipas departamentit ose mjekun e caktuar. `waiting_entries_read` lejon pacientin për vete dhe recepsionin e departamentit. Katalogu dhe oraret shërbehen nga funksionet me projeksione të kufizuara. Privilegjet e drejtpërdrejta të runtime-it kufizohen te leximi i kolonave të lejuara. Funksionet `SECURITY DEFINER` kanë `search_path = pg_catalog, pg_temp`, kualifikojnë referencat dhe kontrollojnë identitetin dhe kontekstin. Backend-i i besuar cakton identitetin vetëm brenda `DatabaseService.transactionAs`.


## Operacionet dhe gjendjet

| Operacioni | Gjendja dhe parakushtet | Efekti dhe prova |
| --- | --- | --- |
| `save_specialization`, `set_staff_specialization`, `set_provider`, `save_type` | Administratori i katalogut në spital. Ndryshimi i rekordit të versionuar kërkon versionin efektiv. Caktimi kërkon staf dhe specializim aktiv. | Katalog i normalizuar me audit `specialization.changed`, `staff_specialization.changed`, `provider.changed`, `type.changed`. Regjistrimet e orëve të rezervuara ruajnë vlerat e tyre. |
| `create_schedule`, `retire_schedule`, `create_exception`, `retire_exception` | Mjeku për orarin e vet ose administratori me leje spitalore. Mbylljen spitalore e vendos administratori. Tërheqja kontrollon që rreshti është ende aktiv. | Krijon ose mbyll historinë e kalendarit. Shkruan audit `schedule.created`, `schedule.retired`, `exception.created` ose `exception.retired`. |
| `book` | Pacient aktiv me lidhje të verifikuar ose recepsion aktiv në departamentin e tipit. Intervali i ardhshëm dhe ofruesi kontrollohen në transaksion. | `REQUESTED` ose `CONFIRMED` sipas tipit. Audit dhe outbox `booking.created`. |
| `transition → CONFIRMED` | Recepsion i departamentit. `REQUESTED` me mbajtje ende aktive, tip aktiv, mjek i përshtatshëm dhe interval ende i vlefshëm. | Përforcon rezervimin ekzistues. Audit dhe outbox `booking.confirmed`. |
| `transition → REJECTED` | Recepsion i departamentit. `REQUESTED` ende aktiv. Arsye e strukturuar. | Liron intervalin dhe ruan orët. Audit dhe outbox `booking.rejected`. |
| `transition → CANCELLED` | Pacient ose recepsion për `REQUESTED` aktiv dhe `CONFIRMED` para fillimit. Recepsioni mund të anulojë edhe `CHECKED_IN` para nisjes së konsultës. Arsye e strukturuar. | Liron intervalin dhe ruan mbërritjen nëse është regjistruar. Audit dhe outbox `booking.cancelled`. |
| `transition → EXPIRED` | Aktori i autorizuar për anulimin, pasi skadon një `REQUESTED`. Një rezervim i ri mbi intervalin mund të materializojë skadimin në të njëjtin transaksion. | Mbyll mbajtjen e skaduar. Audit dhe outbox `booking.expired`. |
| `transition → CHECKED_IN` | Recepsion i departamentit. `CONFIRMED` brenda dritares `[starts_at − 30 min,ends_at)`. | Vendos `checked_in_at`. Audit dhe outbox `booking.checked_in`. |
| `transition → IN_PROGRESS` | Mjeku i caktuar. `CHECKED_IN` dhe koha e fillimit ka mbërritur. | Vendos `started_at`. Audit dhe outbox `booking.started`. |
| `transition → COMPLETED` | Mjeku i caktuar. `IN_PROGRESS`. | Vendos `finished_at`. Audit dhe outbox `booking.completed`. |
| `transition → NO_SHOW` | Recepsioni. `CONFIRMED` pas fundit të intervalit. | Regjistron mungesën e mbërritjes. Audit dhe outbox `booking.no_show`. |
| `reschedule` | Pacient ose recepsion me kontekst në rezervim, version efektiv dhe arsye. `REQUESTED` aktiv ose `CONFIRMED` para fillimit. | I pari bëhet `RESCHEDULED` dhe intervali i ri verifikohet brenda të njëjtit transaksion. Audit për të dy rreshtat dhe outbox `booking.replacement` për rezervimin e ri. Një dështim ruan rezervimin fillestar. |
| `join_waiting`, `withdraw_waiting` | Pacienti aktiv me lidhje ose recepsioni i departamentit. Tërheqja kërkon version efektiv. | Hyrje në `WAITING` ose kalim në `WITHDRAWN`. Audit `waiting.joined` ose `waiting.withdrawn`. Disponueshmëria mbetet e bazuar në kalendarin dhe rezervimet. |

`REQUESTED` zë vend deri në `hold_until`. Disponueshmëria shpërfill afatet e kaluara. Përjashtimi GiST mban rreshtin deri në skadimin eksplicit ose derisa një rezervim i ri mbi intervalin ta kalojë në `EXPIRED` brenda transaksionit. `CONFIRMED`, `CHECKED_IN` dhe `IN_PROGRESS` zënë intervalin e rezervuar. Gjendjet terminale mbrohen nga trigger-at dhe lirojnë intervalin. `reason` përdor `PATIENT_REQUEST`, `SCHEDULING_CHANGE`, `PROVIDER_UNAVAILABLE`, ose `HOLD_EXPIRED` vetëm për skadim.

Historia e planifikimit ruhet nga `booking_history`, kolonat e lifecycle-it dhe zinxhiri `rescheduled_from_id`. Kontrolli i disponueshmërisë, historia dhe koha absolute e përjashtimeve përdorin tekst të normalizuar UTC për kontratat e leximit. Kjo ruan instancën edhe kur klienti SQL ose sesioni përdor një zonë tjetër. Kolonat absolute në tabelat bazë mbeten `timestamptz(3)`.

## Transaksionet dhe konkurrenca

Mutacionet kontrollojnë lejen IAM, kyçin rreshtin e spitalit me `FOR SHARE` dhe shkruajnë revizionin e kalendarit për spitalin. Pas këtij shkrimi rishikojnë autorizimin dhe kontekstin. Kur ekziston një rezervim, ai kyçet me `FOR UPDATE` përpara versionit, gjendjes dhe ndryshimit. Rezervimi i ri rivlerëson pacientin, orarin, konfliktet dhe përshtatshmërinë e ofruesit. Kyçja e stafit dhe caktimit aktiv të ofruesit mbron ndryshimet e njëkohshme të statusit dhe caktimit. Të gjitha mutacionet e kalendarit brenda spitalit kalojnë nga i njëjti revizion, duke përfshirë përjashtimet për të gjithë spitalin. Spitalet kanë revizione të pavarura.

GiST mbron intervalin edhe nëse një shkrim konkurrues shmang parakontrollin. Indeksi përdor `provider_id` dhe `tstzrange(starts_at,ends_at,'[)')`. Kërkon PostgreSQL me modulin e besuar `btree_gist` dhe rolin e migrimit me `CREATE` në databazë. Shkrimi i revizionit i detyron transaksionet me snapshot të vjetruar të rikthehen me konflikt në izolime si `REPEATABLE READ`. Operacionet e leximit përdorin snapshot-in e tyre pa rezervuar interval. Serializimi për spital është një zgjedhje për këtë bazë. Matja e kapacitetit nën ngarkesë reale pret një mjedis të autorizuar. [Moduli btree_gist i PostgreSQL 18](https://www.postgresql.org/docs/18/btree-gist.html) · [Izolimi i transaksioneve](https://www.postgresql.org/docs/18/transaction-iso.html).

Idempotenca e P02.05 përdor spital, aktor, emër operacioni, UUID riprovimi dhe hash parametrash. Funksionet rishikojnë kontekstin para kthimit të një rezultati të mëparshëm. Përsëritja me të njëjtët parametra kthen rezultatin e parë. Parametrat e ndryshëm me të njëjtin çelës kthejnë `23505`. Versionet e vjetra dhe konfliktet e izolimit kthejnë `40001`, mbivendosja fizike kthen `23P01`, autorizimi i munguar `42501`, koha e paqartë ose e pavlefshme `22007` dhe tranzicionet ose intervalet e palejuara zakonisht `23514`. Riprovimet përdorin kontekst të ri të autorizuar dhe versionin e lexuar sërish kur përplasja vjen nga revizioni.

## Audit, njoftime dhe episodet klinike

`workflow_events` ruan aktorin nga identiteti i transaksionit, spitalin, burimin, llojin dhe ndryshimin e gjendjes ose intervalit. Kufizimi i ri lejon `request_id NULL` vetëm për ngjarjet `appointment.*`. Ngjarjet e workflow-t vazhdojnë të referojnë kërkesën e tyre. Outbox-i përdor të njëjtin `event_id`, `schema_version=1` dhe payload-in `{"appointmentId": "<uuid>"}` për ngjarjet përkatëse të rezervimit. Kolona `published_at` mbetet `NULL`. Regjistrimet e pritjes dhe administrimi i kalendarit kanë audit dhe presin specifikim të njoftimeve. Historiku i lexueshëm i rezervimit nxjerr ngjarjet dhe ndryshimet e autorizuara duke fshehur identitetin e brendshëm të aktorit dhe transaksionit.

Rezervimi, check-in, konsultimi dhe episodi janë entitete të ndryshme. P02.07 ruan identitetin e pacientit në rezervim. Krijimi ose lidhja automatike e episodit pret rregulla specifike. Kontrata e ardhshme mund të lidhë episodin përmes `(hospital_id,patient_id,encounter_id)`, të kontrollojë gjendjen e mbërritjes dhe lejen e posaçme, dhe të përdorë transaksionin e kujdesit me idempotencë. Përfundimi i vizitës nuk ndryshon episodin, detyrat klinike ose kërkesat e hapura. Mbyllja vazhdon të ndjekë mbrojtjet e P02.06. [Pacientët dhe personeli](patient-staff-foundation.md) · [Koordinimi klinik](clinical-coordination.md).

## Gjurmueshmëria dhe backlog-u

| Detyrat | Entitetet dhe provat |
| --- | --- |
| A–C | Specializimet, provider, tipat. Testet provojnë dublikatat, statusin e stafit dhe anëtarësisë, filtrimin dhe vetëm projeksionin publik. |
| D–G | Orari periodik, përjashtimet dhe `availability`. Testet provojnë intervalet e pavlefshme, spitalin e huaj, DST, kufirin e datave, përparësinë e përjashtimeve dhe historinë e orëve. |
| H–M | `appointments`, GiST, `book`, `transition`, `reschedule`. Provat përfshijnë vetëshërbim, recepsion pa llogari pacienti, vetëm një rezervim konkurrues, skadim, konfirmim, anulim dhe zëvendësim atomik. |
| N–P | Lista e pritjes, check-in, fillimi, përfundimi, no-show dhe ruajtja e episodit aktiv. Alokimi i ofertave dhe lidhja e episodeve presin kërkesa të veçanta. |
| Q–T | Lejet, RLS, grantet, revizioni, versioni, idempotenca dhe audit/outbox. Testet me runtime dhe anon provojnë mohimin e qasjes, garat dhe rollback-un atomik. |
| U–V | Migrimi i shtatë, testet e historikut dhe katalogut, instalim nga zero dhe kalim inkremental me rreshtat e ekzistueshëm. [Suite-i i vizitave](../../backend/test/database/appointment.db-spec.ts). |

| Gjendja | Kërkesa |
| --- | --- |
| Implementuar | Baza e databazës për rezervimet, specialistët, oraret, disponueshmërinë, gjendjet, autorizimin dhe pritjen. |
| Pjesërisht implementuar | Specializimi ka katalog dhe lidhje të kontrolluara, ndërsa verifikimi profesional është i shtyrë. Njoftimet presin te outbox-i. |
| Shtyrë | Sinkronizimi real i identitetit me Supabase, verifikimi real i pacientit, kontaktet dhe kontaktet emergjente, pajtimi i të dhënave të pacientit, verifikimi i licencave, autorizimi klinik sipas departamentit, delegimi klinik, eskalimet e përsëritura te mjeku, shënimet e lira klinike, pajtimi i amendamenteve të përgjigjes dhe ndjekjes infermierore, rikuperimi pas mbylljes së episodit, rihapja, publikimi i outbox-it dhe integrimi real mobil. |
| Bllokuar nga specifikimi | Ofertat nga lista e pritjes dhe afatet e tyre, QR check-in, lidhja e episodit me vizitën, planifikimi ndërspitalor dhe konfliktet për të njëjtin pacient te ofrues të ndryshëm. |
| Pa testim real | Integrimi mobil dhe Supabase, kapaciteti në produksion, burimi i verifikimit profesional dhe dërgimi i njoftimeve. |

Ambulance Management mund të ripërdorë spitalet, ambientet, IAM, pacientët me rekord të përkohshëm, episodet emergjente dhe auditin. Pranimi apo transferimi, disponueshmëria e ekuipazhit, konteksti ndërspitalor dhe dorëzimi i pacientit kërkojnë kontratat e tyre. Intervalet e vizitave i përkasin kalendarit ambulator.

## Provat e verifikimit

Ekzekutimi përdori PostgreSQL 18.0, Prisma CLI, Client dhe Adapter PG 7.10.1, Node.js 24.22.1 dhe npm 11.19.1. Fixture-i krijon databaza të reja në loopback me porta të përkohshme, role të kufizuara dhe të dhëna sintetike. Përpara komandave Prisma që lidhen me databazën verifikohen emri i databazës, adresa, porta, versioni dhe roli i migrimit.

| Komanda | Rezultati i verifikuar | Dalja |
| --- | --- | --- |
| `npm.cmd run build` | Backend i ndërtuar me Prisma Client të gjeneruar | 0 |
| `npm.cmd run lint` | Backend dhe testet pas heqjes së deklarimit të papërdorur | 0 |
| `npm.cmd test` dhe `npm.cmd run test:e2e` | 20 teste unitare dhe 5 E2E | 0 për secilën |
| `npm.cmd run test:db -- test/database/hospital.db-spec.ts` | Provë fillestare e instalimit nga zero. 23 teste kaluan | 0 |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<raport-i-përkohshëm>` | 169 teste në shtatë grupe. 23 Hospital, 40 IAM, 31 Org, 19 Care, 15 Workflow, 18 Coordination dhe 23 Appointment | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run prisma:generate` | Skema e vlefshme dhe Prisma Client 7.10.1 | 0 për secilën |
| `prisma migrate deploy` brenda fixture-it | Instalimi i shtatë migrimeve nga zero, kalimi nga P02.06 me të dhëna dhe përsëritja e deploy | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda fixture-it | Pa dallime në pjesën që modelon Prisma. Katalogu PostgreSQL verifikoi veçmas RLS, GiST dhe `btree_gist` | 0 |
| `Get-FileHash -Algorithm SHA256` | Të gjashtë checksum-et paraprake përputhen. Testi kontrolloi edhe historikun në `hospitalflow_meta._prisma_migrations` dhe të dhënat P02.06 | 0 |
| `npm.cmd exec -- tsc --noEmit --incremental false` dhe `npm.cmd exec -- tsc --noEmit` | Backend dhe mobile | 0 për secilën |
| `npm.cmd run prepare:runtime -- <drejtori-e-përkohshme>` dhe `npm.cmd ci --omit=dev --offline` | Artefakt i izoluar me 131 paketa të instaluara. `node --input-type=module` ngarkoi `AppointmentStatus`, `PrismaClient` dhe `PrismaPg` | 0 për secilën |
| `npm.cmd audit` dhe `npm.cmd audit --omit=dev` | 0 gjetje në të dyja, kundrejt 0 dhe 0 në baseline | 0 për secilën |
| `git diff --check` dhe `git status --short --branch` | Dega `feature/hospitalflow-one-architecture`. Ndryshimet janë në pemën lokale bashkë me punën paraprake | 0 për secilën |

Totali është **194 teste të kaluara** me 171 ekzistuese dhe 23 të reja. Ekzekutimi i PostgreSQL zgjati 178.97 s. Suite-i i vizitave zgjati 64.52 s, prej të cilave 3.70 s ishin trupat e testeve dhe rreth 60.82 s ishin nisja, migrimet, mbyllja dhe koha e fixture-it. Testet përdorën kufijtë ekzistues të kohës dhe maksimumi tri instanca njëkohësisht.

Ekzekutimi i parë i plotë raportoi 164 të kaluara dhe 5 të dështuara. Tri dështime zbuluan humbjen e offset-it në rezultatet e disponueshmërisë të lexuara nga Prisma. Funksionet e leximit për kohët absolute tani kthejnë ISO 8601 në UTC. Testi i katalogut kthen emrat e kufizimeve si `text[]`. Testi historik i Care përfshin edhe dy tabelat dhe indeksin e ri të specializimeve. Pas korrigjimeve, të 169 testet e databazës kaluan.

SHA-256 i migrimit të shtatë është `8D2C85953122EE3E665284BAB4FBCFFCF6BC00AC3FE2FD892C09196043203E36`. Katalogu kalon nga 39 në 48 tabela domeni, nga 66 në 86 leje dhe nga 212 në 235 lidhje rol–leje. Numri i roleve mbetet 23. Testimi mbeti në PostgreSQL 18 të izoluar. P02.07 përdor varësitë npm dhe lockfile-in e baseline-it.
