
# P02.10.04 — Koordinimi laboratorik

## Fushëveprimi i miratuar

P02.10.04 shton një bazë PostgreSQL 18 për konfigurimin e katalogut, porositë me disa teste, identitetin dhe kujdestarinë e mostrave, përpunimin, versionimin, verifikimin, publikimin, korrigjimin dhe konfirmimin klinik. Migrimi i 13-të krijon skemën `hospitalflow_laboratory`. Prisma 7.10.1 hartëzon modelet relacionale. Historia e migrimeve ruhet në `hospitalflow_meta`.

LB-01–LB-13 janë identifikuesit e propozuar në kërkesën e autorizuar P02.10.04. Inventari i projektit nuk kishte specifikim të veçantë të miratuar për teste, metoda, intervale reference, licenca ose rrjedhën pas daljes. Çdo vlerë dhe pajisje në provat e kësaj pakete është sintetike. Matrica në fund dallon mbështetjen e databazës nga ndërfaqet dhe proceset e ardhshme.

## Pronësia dhe infrastruktura

| Koncepti | Burimi autoritativ | Lidhja laboratorike |
| --- | --- | --- |
| Spitali, departamenti, reparti, dhoma dhe shtrati | `hospitalflow`, `hospitalflow_org` | Spitali dhe departamentet identifikojnë porosinë. Care dhe Transport menaxhojnë vendet dhe shtratin. |
| Identiteti, anëtarësia, rolet dhe lejet | `hospitalflow_iam`, `DatabaseService.transactionAs` | Identitet dhe aktivitet për çdo veprim. Roli pa kontekst nuk mjafton. |
| Pacienti, episodi, personeli, ekipi, specializimi | `hospitalflow_care` | Referenca kompozite, autorizim i kujdesit, anëtarësi aktive në departament dhe specializim aktual për verifikim. |
| Porosia bazë, detyra, caktimi, varësia, verifikimi, eskalimi | `hospitalflow_workflow` | Kategoria `LABORATORY_ORDER`, një detyrë e detyrueshme për çdo artikull, caktim dhe varësi të përbashkëta. Eskalimi specifik laboratorik mbetet i shtyrë. |
| Pajisja, aftësia, siguria teknike dhe rezervimi ekskluziv | `hospitalflow_equipment` | Identitet kanonik dhe rezervim i të njëjtit aset me qëllimin `LABORATORY`. |
| Porosia e transportit, udhëtimi dhe dorëzimi | `hospitalflow_transport` | Rezervim i përbashkët. Kontrata e ardhshme e lidhjes për transportin e pacientit përshkruhet më poshtë. |
| Mostra, përpunimi dhe rezultati | `hospitalflow_laboratory` | Evidencë specifike dhe lidhje me burimet ekzistuese. |
| Auditi, outbox dhe çelësat e përsëritjes | `hospitalflow_workflow` | Shkrim atomik brenda transaksionit të domenuar. |

## Katalogu dhe porosia

`specimen_types` dhe `tests` mbajnë kodet e qëndrueshme. Çdo ndryshim i tipit të mostrës krijon një revizion. Publikimi i testit lidh një revizion aktiv lokal të tipit, specializimin lokal për verifikim, komponentët dhe mënyrën e përpunimit. Testi ka kod unik për spital dhe departament. Tipi ka kod unik në spital. Ndryshimi i aktivitetit ndikon në përdorimin e ardhshëm të katalogut, ndërsa artikulli mban revizionin origjinal. Filtri i katalogut paraqet versionin e fundit të testit aktiv dhe tipin e aktivizuar. Për të përditësuar labellin, njësinë ose zgjedhjet publikohet revizion i ri.

Komponentët janë `NUMERIC`, `CODED`, `QUALITATIVE` ose `TEXT`. Publikimi pranon 1–32 komponentë dhe së paku një të detyrueshëm. Zgjedhjet e koduara dhe cilësore janë identifikues të veçantë të konfiguruar. Për komponentët numerikë njësia është tekst i përcaktuar në katalog ose mungon. Vlerat e dërguara si tekst përdorin deri në 20 shifra para pikës dhe 18 pas pikës. Kolona është `decimal(38,18)`, shfaqur si tekst në projeksione. Kontrolli përpara konvertimit ndalon rrumbullakosjen e fshehtë, eksponentët dhe vlerat jofinite. Komponenti i lënë bosh nuk ka rresht. Zero ka rresht dhe vlerë të shprehur. Njësia duhet të përputhet saktësisht. Teksti i kufizuar ka maksimum 240 karaktere dhe refuzon karakteret e kontrollit. Interpretimi, intervalet e referencës dhe standardizimi LOINC/UCUM mbeten për konfigurim dhe specifikim të mëvonshëm.

`create_order` kërkon mjek në ekipin aktiv të kujdesit dhe në departamentin burimor. Pacienti, episodi aktiv dhe spitali përputhen. Krijohen 1–32 artikuj të ndryshëm, secili me një detyrë `LAB_<kodi>` me verifikim të detyrueshëm. `add_order_item` dhe `add_dependency` lejohen para shqyrtimit. `review_order` kërkon staf aktiv të laboratorit pritës dhe së paku një artikull aktiv. Pjesa e treguar si e përfunduar numëron secilin artikull të publikuar ose të anuluar. Për mbylljen kërkohet që secili artikull të ketë një rezultat efektiv ose anulim të dokumentuar. Anulimi është i mundur për artikull të panisur pa rezervim efektiv apo pasardhës të pazgjidhur. Kur të gjithë artikujt janë anuluar, kërkesa workflow mbyllet si `CANCELLED`. Përzierja e anulimeve të autorizuara dhe rezultateve efektive mund të mbyllet si `COMPLETED`. Pranimi i rezultatit mbetet veprim klinik i pavarur.

## Identiteti dhe cikli i mostrës

Regjistrimi kërkon porosi të shqyrtuar, pacient dhe episod të barabartë me porosinë dhe artikuj të së njëjtës porosi me të njëjtin revizion tipi. Identifikuesi i pranimit është unik për spital dhe mbahet i pandryshueshëm. Formati pranon 1–48 shenja ASCII të mëdha alfanumerike, vizë dhe nënvizë sipas kufizimit SQL. Ai mund të përdoret si referencë e ardhshme barkodi. Aplikacioni nuk gjeneron apo skanon etiketa.

Një mostër mund të ketë disa artikuj ku tipi vlen, ndërsa secili artikull ka maksimum një lidhje aktive. Lidhjet e vjetra ruajnë kohën e mbylljes. Refuzimi mbyll lidhjet aktuale. `replace_specimen` krijon identitet të ri dhe i rilidh artikujt e pazgjidhur përmes identitetit dhe tipit të vjetër. Një mostër e refuzuar mund të ketë vetëm një pasardhës të drejtpërdrejtë. Mbledhja e zëvendësimit kërkon dëshmi të re. Shumë mostra njëkohësisht për të njëjtin test, alikuotat dhe ritestimi laboratorik me përpunim të ri janë kërkesa të shtyra.

| Gjendja paraprake | Veprimi dhe gjendja e re | Autorizimi dhe evidenca |
| --- | --- | --- |
| Pa mostër | `REGISTERED` | Mjek, infermier ose kryeinfermier i caktuar në episod dhe i autorizuar në burim. ID, revizion tipi dhe identifikues pranimi. |
| `REGISTERED` | `COLLECTED` | Personel i kujdesit në burim. Aktor i verifikuar, kohë e deklaruar ose e regjistruar nga serveri. |
| `COLLECTED` | `HANDED_OVER` | Personel i kujdesit në burim. Evidencë e veçantë. |
| `HANDED_OVER` | `IN_TRANSIT` | Personel i kujdesit në burim. Evidencë e veçantë. |
| `IN_TRANSIT` | `RECEIVED` | Laboratori destinacion, identifikuesi i plotë i saktë dhe koha. |
| `RECEIVED` | `ACCEPTED` ose `REJECTED` | Laboratori destinacion, me arsye për refuzimin. |
| `REJECTED` | Mostër pasardhëse `REGISTERED` | Kujdesi burimor regjistron dhe lidh pasardhësin. Gjendja origjinale ruhet. |
| `ACCEPTED` me përpunim të përfunduar | Evidencë `PROCESSED` | Tekniku i caktuar, një ngjarje për përpunim. Pranimi i mostrës vazhdon të jetë i vlefshëm për artikujt e tjerë të lidhur. |

`custody_events` ruan aktorin, burimin, destinacionin, kohën e ngjarjes dhe të regjistrimit. Koha e kufizuar nga serveri duhet të jetë e fundme, kronologjike dhe brenda kohës së regjistrimit. Çdo fazë e mostrës regjistrohet vetëm një herë. Arsyeja e refuzimit i përket vetëm `REJECTED`, ndërsa lidhja me përpunimin i përket vetëm `PROCESSED`. Këto janë dëshmi të rrjedhës së regjistrimit. Procedurat e mbledhjes, ruajtjes dhe disponimit kërkojnë miratim klinik.

## Përpunimi dhe pajisjet

Çdo version i testit ka përpunim të konfiguruar manual kur kategoria dhe aftësia mungojnë, ose përdor një çift të përcaktuar nga katalogu lokal kanonik. I njëjti identitet aseti përdoret nga domenet. Gjatë përgatitjes verifikohen spitali, departamenti kujdestar i laboratorit, aftësia, kategoria aktive, kushti `SERVICEABLE`, përputhja e inspektimit dhe rikthimi aktual në shërbim. Një provë sintetike përdor aftësinë e përbashkët të një pajisjeje transporti për të ushtruar konfliktin në të njëjtin rresht kanonik. Kjo paraqet një skenar teknik të rezervimit.

| Nga | Në | Parakushti dhe efekti |
| --- | --- | --- |
| Detyrë `ACCEPTED`, mostër `ACCEPTED` | `PREPARED` | Tekniku i caktuar dhe varësitë e zgjidhura. Kur kërkohet pajisja, merret një rezervim ekskluziv i menjëhershëm me `equipment.acquire`. |
| `PREPARED` | `RUNNING` | Ruhet fillimi i përpunimit, detyra kalon `IN_PROGRESS`, rezervimi shënon fillimin. Kontrollohen sërish aftësia, siguria, versioni i kategorisë dhe gjenerata teknike. |
| `PREPARED` | `CANCELLED` | Tekniku mbyll përgatitjen dhe liron rezervimin e panisur brenda transaksionit. |
| `RUNNING` | `COMPLETED` | Autorizimi teknik ende vlen. Regjistrohen përfundimi dhe kujdestaria dhe lirohet rezervimi kanonik. |
| `RUNNING` pas cenimit teknik | `INTERRUPTION_REQUIRED` si projeksion | Kontrolli mbi asetin ndryshon gjeneratën ose vlefshmërinë teknike. Rezervimi aktiv vazhdon. Kufizimi gjatë përdorimit regjistron `equipment.laboratory.attention_required`. |
| `RUNNING` me autorizim teknik të pavlefshëm | `INTERRUPTED` | Tekniku regjistron ndërprerjen. Aseti mbetet i rezervuar dhe historiku i mostrës ruhet. |

Tekniku mund të nisë përpunimin vetëm pasi ka pranuar caktimin aktiv. Një artikull ka maksimum një përpunim të vlefshëm, me historik për përgatitjet e anuluara para nisjes. Kufizimi teknik nuk merr kyç të porosisë, gjatë një operacioni që mban kyçin e asetit. Nisja dhe përfundimi rikontrollojnë gjendjen nën kyçin kanonik. Një rezervim i nisur dhe i ndërprerë nuk mbyllet me komandën e zakonshme të laboratorit apo të pajisjeve. Punët e tjera ekskluzive, përfshirë mirëmbajtjen, ndeshin të njëjtin indeks të rezervimit. Përfundimi rutinë, regjistrimi i rezultatit dhe mbyllja rutinë e porosisë mbeten të bllokuara deri në një dispozicion të autorizuar që kërkon kontratë të veçantë. Planifikimi me intervale kohore mbetet zgjerim i përbashkët.

## Rezultati dhe vendimi klinik

| Veprimi | Parakushti | Pasoja |
| --- | --- | --- |
| `record_result` | Përpunim `COMPLETED` nga tekniku i caktuar | Version draft i pandryshueshëm me komponentët e revizionit të porositur. Dëshmia e përpunimit dhe identiteti i pacientit gjenden përmes artikullit dhe porosisë. |
| `submit_result` | Versioni i fundit, autori i caktuar dhe komponentët e detyrueshëm | Regjistër dërgimi i veçantë. Për rezultatin fillestar, detyra dorëzohet dhe lidhet me verifikimin ekzakt të workflow-t. |
| `verify_result` | Version i dorëzuar, specialist aktual në të njëjtin departament dhe aktor tjetër nga autori | Vendim i pavarur dhe i pandryshueshëm. Refuzimi dokumentohet me arsye dhe e rikthen detyrën fillestare në punë. |
| `release_result` | I njëjti version i miratuar, specialist aktual i ndryshëm nga autori dhe shenjim i qartë i rëndësisë | Publikimi shtohet dhe bëhet efektiv atomikisht. Për publikimin fillestar mbyllet detyra dhe caktimi. Verifikuesi mund të kryejë publikimin. |
| `correct_result` | Publikimi ekzakt efektiv, arsye, autori i caktuar dhe episod aktiv | Version i ri me lidhje me publikimin paraardhës. Ai kalon sërish dorëzimin, verifikimin dhe publikimin. |
| `acknowledge_result` | Publikimi efektiv, mjek/infermier/kryeinfermier në Care | Dëshmi e veçantë për aktorin dhe publikimin ekzakt. Çdo publikim kërkon pranimin e vet. |

`results.latest_number` dhe `results.effective_number` i ndajnë draftet nga publikimi efektiv. Publikimet e vjetra dhe vlerat mbeten të lexueshme me kontekstin klinik aktiv dhe filtrin historik. Përgatitësi i caktuar mund t'i shohë draftet e artikullit. Verifikuesi me specializimin aktiv të kërkuar sheh vetëm versionet e dorëzuara, përveçse kur ka caktim si përgatitës. Pacientët dhe rolet teknike nuk marrin projeksione klinike. Publikimi me shenjimin njerëzor të rëndësisë regjistron ngjarje dhe një rekord outbox për atë publikim. `published_at IS NULL` tregon se ngjarja pret botim. Vlerësimi klinik, dërgimi i jashtëm dhe pranimi klinik kanë evidenca të veçanta. Nuk ka pragje automatike.

## Mbyllja e episodit dhe rezultatet e vonuara
Mbyllja e episodit vazhdon të zbatojë guard-in e Care dhe Clinical Coordination për vendndodhjen aktive dhe workflow-n e hapur. Guard-i laboratorik bllokon mbylljen edhe për korrigjimin e pazgjidhur të një porosie administrative tashmë të mbyllur. Korrigjimi krijon version të ri të rreshtit të episodit për të mbrojtur lexuesit me snapshot më të vjetër. Refuzimi i pavarur i korrigjimit ose publikimi i versionit të ri e zgjidh këtë bllokim. Të dhënat e përfunduara ruhen me episodin origjinal. Veprimet dhe projeksioni klinik kërkojnë kujdes aktiv, ndërsa historiku departamental i laboratorit ruhet sipas lejes përkatëse. Hyrja klinike pas mbylljes, detyra e marrësit dhe dispozicioni i një procesi të ndërprerë kërkojnë politikë të autorizuar para aktivizimit. Konfirmimi nuk sjell diagnozë, trajtim ose ndryshim të shtratit.

## ERD teknik

```mermaid
erDiagram
    CARE_PATIENTS ||--o{ CARE_ENCOUNTERS : ka
    CARE_ENCOUNTERS ||--o{ WORKFLOW_REQUESTS : kontekst
    WORKFLOW_REQUESTS ||--o| ORDERS : "zgjeron LABORATORY_ORDER"
    WORKFLOW_REQUESTS ||--o{ WORKFLOW_TASKS : permban
    ORDERS ||--|{ ORDER_ITEMS : permban
    ORDER_ITEMS ||--|| WORKFLOW_TASKS : zbaton
    SPECIMEN_TYPES ||--|{ SPECIMEN_TYPE_REVISIONS : versionon
    TESTS ||--o{ TEST_REVISIONS : versionon
    SPECIMEN_TYPE_REVISIONS ||--o{ TEST_REVISIONS : kerkohet
    TEST_REVISIONS ||--|{ COMPONENTS : percakton
    TEST_REVISIONS ||--o{ ORDER_ITEMS : fikson
    ORDERS ||--o{ SPECIMENS : autorizon
    SPECIMEN_TYPE_REVISIONS ||--o{ SPECIMENS : percakton
    SPECIMENS o|--o| SPECIMENS : zevendeson
    ORDER_ITEMS ||--o{ SPECIMEN_ITEMS : historik
    SPECIMENS ||--|{ SPECIMEN_ITEMS : sherben
    SPECIMENS ||--|{ CUSTODY_EVENTS : gjurmon
    SPECIMEN_ITEMS ||--o{ PROCESSING_RUNS : evidence
    EQUIPMENT_ASSETS ||--o{ EQUIPMENT_RESERVATIONS : rezervon
    EQUIPMENT_RESERVATIONS o|--o| PROCESSING_RUNS : mbulon
    PROCESSING_RUNS o|--o| CUSTODY_EVENTS : perfundon
    ORDER_ITEMS ||--o| RESULTS : prodhon
    PROCESSING_RUNS ||--o| RESULTS : burim
    RESULTS ||--|{ RESULT_VERSIONS : versionon
    RESULT_VERSIONS ||--o{ RESULT_VALUES : permban
    COMPONENTS ||--o{ RESULT_VALUES : tipizon
    RESULT_VERSIONS ||--o| RESULT_SUBMISSIONS : dorezohet
    WORKFLOW_VERIFICATIONS o|--o| RESULT_SUBMISSIONS : "lidh dërgimin e parë"
    RESULT_SUBMISSIONS ||--o| RESULT_VERIFICATIONS : vendos
    RESULT_VERIFICATIONS ||--o| RESULT_RELEASES : lejon
    RESULTS ||--o{ RESULT_RELEASES : historik
    RESULT_RELEASES o|--o{ RESULT_VERSIONS : paraardhes
    RESULT_RELEASES ||--o{ ACKNOWLEDGMENTS : pranohet
```

Kardinaliteti i `SPECIMEN_ITEMS` është historik. Indeksi i pjesshëm kufizon lidhjen aktive në një për artikull. Publikimi efektiv është një referencë e vetme e rezultatit. Staff, IAM, Org dhe tenant-i janë të përbashkët në çelësat e mëposhtëm.

## Fjalori i plotë i të dhënave

Çdo tabelë në këtë seksion i përket `hospitalflow_laboratory`. FK-të janë `ON DELETE RESTRICT ON UPDATE RESTRICT`. Referencat me emra të pakualifikuar në fjalor janë brenda kësaj skeme. RLS dhe kufizimet me trigger përshkruhen pas tabelave. Tipat dhe përkufizimet autoritative janë në SQL dhe në skemën Prisma. [Migrimi i 13-të](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql) · [Prisma](../../backend/prisma/schema.prisma)

### `specimen_types`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `code` | `varchar(24)` | `NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `active` | `boolean` | `NOT NULL` |
| `version` | `integer` | `NOT NULL DEFAULT 1 CHECK (version>0)` |
| `created_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- FK `(hospital_id)` → `hospitalflow.hospitals(id)`
- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,code)`

### `specimen_type_revisions`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `type_id` | `uuid` | `NOT NULL` |
| `revision` | `integer` | `NOT NULL CHECK (revision>0)` |
| `label` | `varchar(120)` | `NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]\|[[:space:]]$\|[[:cntrl:]]')` |
| `active` | `boolean` | `NOT NULL` |
| `published_by_staff_id` | `uuid` | `NOT NULL` |
| `published_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,type_id,revision)`
- FK `(hospital_id,type_id)` → `specimen_types(hospital_id,id)`
- FK `(hospital_id,published_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `tests`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `department_id` | `uuid` | `NOT NULL` |
| `code` | `varchar(24)` | `NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `active` | `boolean` | `NOT NULL` |
| `version` | `integer` | `NOT NULL DEFAULT 0 CHECK (version>=0)` |
| `created_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,department_id,id)`
- `UNIQUE (hospital_id,department_id,code)`
- FK `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)`

### `test_revisions`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `test_id` | `uuid` | `NOT NULL` |
| `specimen_type_revision_id` | `uuid` | `NOT NULL` |
| `verifier_specialization_id` | `uuid` | `NOT NULL` |
| `equipment_category` | `hospitalflow_equipment.category_code` | `NULL` |
| `equipment_capability` | `hospitalflow_equipment.capability_code` | `NULL` |
| `revision` | `integer` | `NOT NULL CHECK (revision>0)` |
| `label` | `varchar(120)` | `NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]\|[[:space:]]$\|[[:cntrl:]]')` |
| `published_by_staff_id` | `uuid` | `NOT NULL` |
| `published_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,test_id,revision)`
- `UNIQUE (hospital_id,test_id,id,specimen_type_revision_id)`
- FK `(hospital_id,test_id)` → `tests(hospital_id,id)`
- FK `(hospital_id,specimen_type_revision_id)` → `specimen_type_revisions(hospital_id,id)`
- FK `(hospital_id,verifier_specialization_id)` → `hospitalflow_care.professional_specializations(hospital_id,id)`
- FK `(hospital_id,published_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((equipment_category IS NULL)=(equipment_capability IS NULL))`

### `components`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `test_revision_id` | `uuid` | `NOT NULL` |
| `code` | `varchar(32)` | `NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$')` |
| `label` | `varchar(120)` | `NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]\|[[:space:]]$\|[[:cntrl:]]')` |
| `kind` | `value_kind` | `NOT NULL` |
| `required` | `boolean` | `NOT NULL` |
| `unit` | `varchar(32)` | `CHECK (unit<>'')` |
| `choices` | `jsonb` | `NULL` |

- `UNIQUE (hospital_id,test_revision_id,code)`
- `UNIQUE (hospital_id,test_revision_id,id,kind)`
- FK `(hospital_id,test_revision_id)` → `test_revisions(hospital_id,id)`
- `CHECK (kind='NUMERIC' OR unit IS NULL)`
- `CHECK ((kind IN ('CODED','QUALITATIVE'))=(choices IS NOT NULL))`
- `CHECK (choices IS NULL OR jsonb_typeof(choices)='array')`

### `orders`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `patient_id` | `uuid` | `NOT NULL` |
| `encounter_id` | `uuid` | `NOT NULL` |
| `source_department_id` | `uuid` | `NOT NULL` |
| `department_id` | `uuid` | `NOT NULL` |
| `ordered_by_staff_id` | `uuid` | `NOT NULL` |
| `ordered_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `reviewed_by_staff_id` | `uuid` | `NULL` |
| `reviewed_at` | `timestamptz(3)` | `NULL` |
| `version` | `integer` | `NOT NULL DEFAULT 0 CHECK (version>=0)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,id,department_id)`
- FK `(hospital_id,patient_id,encounter_id,id)` → `hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id)`
- FK `(hospital_id,source_department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- FK `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- FK `(hospital_id,ordered_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,reviewed_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((reviewed_at IS NULL)=(reviewed_by_staff_id IS NULL))`
- `CHECK (reviewed_at IS NULL OR reviewed_at>=ordered_at)`

### `order_items`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `order_id` | `uuid` | `NOT NULL` |
| `department_id` | `uuid` | `NOT NULL` |
| `test_id` | `uuid` | `NOT NULL` |
| `test_revision_id` | `uuid` | `NOT NULL` |
| `specimen_type_revision_id` | `uuid` | `NOT NULL` |
| `task_id` | `uuid` | `NOT NULL UNIQUE` |
| `created_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `cancelled_by_staff_id` | `uuid` | `NULL` |
| `cancelled_at` | `timestamptz(3)` | `NULL` |
| `cancellation_reason` | `cancellation_reason` | `NULL` |

- `UNIQUE (hospital_id,order_id,test_id)`
- `UNIQUE (hospital_id,order_id,id,specimen_type_revision_id)`
- `UNIQUE (hospital_id,order_id,id,test_revision_id)`
- FK `(hospital_id,order_id,department_id)` → `orders(hospital_id,id,department_id)`
- FK `(hospital_id,department_id,test_id)` → `tests(hospital_id,department_id,id)`
- FK `(hospital_id,test_id,test_revision_id,specimen_type_revision_id)` → `test_revisions(hospital_id,test_id,id,specimen_type_revision_id)`
- FK `(hospital_id,order_id,task_id)` → `hospitalflow_workflow.tasks(hospital_id,request_id,id)`
- FK `(hospital_id,cancelled_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((cancelled_at IS NULL)=(cancelled_by_staff_id IS NULL) AND (cancelled_at IS NULL)=(cancellation_reason IS NULL))`
- `CHECK (cancelled_at IS NULL OR cancelled_at>=created_at)`

### `specimens`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `order_id` | `uuid` | `NOT NULL` |
| `type_revision_id` | `uuid` | `NOT NULL` |
| `accession` | `varchar(48)` | `NOT NULL CHECK (accession COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$')` |
| `replaces_id` | `uuid` | `NULL` |
| `state` | `specimen_state` | `NOT NULL DEFAULT 'REGISTERED'` |
| `registered_by_staff_id` | `uuid` | `NOT NULL` |
| `registered_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,accession)`
- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,order_id,id,type_revision_id)`
- `UNIQUE (replaces_id)`
- FK `(hospital_id,order_id)` → `orders(hospital_id,id)`
- FK `(hospital_id,type_revision_id)` → `specimen_type_revisions(hospital_id,id)`
- FK `(hospital_id,order_id,replaces_id,type_revision_id)` → `specimens(hospital_id,order_id,id,type_revision_id)`
- FK `(hospital_id,registered_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (replaces_id IS NULL OR replaces_id<>id)`

### `specimen_items`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `order_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL` |
| `specimen_id` | `uuid` | `NOT NULL` |
| `type_revision_id` | `uuid` | `NOT NULL` |
| `linked_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `ended_at` | `timestamptz(3)` | `NULL` |

- `UNIQUE (hospital_id,order_id,item_id,specimen_id)`
- FK `(hospital_id,order_id,item_id,type_revision_id)` → `order_items(hospital_id,order_id,id,specimen_type_revision_id)`
- FK `(hospital_id,order_id,specimen_id,type_revision_id)` → `specimens(hospital_id,order_id,id,type_revision_id)`
- `CHECK (ended_at IS NULL OR ended_at>=linked_at)`

### `processing_runs`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `order_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL` |
| `specimen_id` | `uuid` | `NOT NULL` |
| `technician_staff_id` | `uuid` | `NOT NULL` |
| `asset_id` | `uuid` | `NULL` |
| `reservation_id` | `uuid` | `UNIQUE` |
| `safety_generation` | `integer` | `CHECK (safety_generation>=0)` |
| `equipment_category_version` | `integer` | `CHECK (equipment_category_version>=0)` |
| `state` | `processing_state` | `NOT NULL DEFAULT 'PREPARED'` |
| `prepared_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `started_at` | `timestamptz(3)` | `NULL` |
| `ended_at` | `timestamptz(3)` | `NULL` |

- `UNIQUE (hospital_id,order_id,item_id,id)`
- `UNIQUE (hospital_id,specimen_id,id)`
- FK `(hospital_id,order_id,item_id,specimen_id)` → `specimen_items(hospital_id,order_id,item_id,specimen_id)`
- FK `(hospital_id,asset_id,order_id,reservation_id)` → `hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,id)`
- FK `(hospital_id,technician_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (num_nonnulls(asset_id,reservation_id,safety_generation,equipment_category_version) IN (0,4))`
- `CHECK ((state IN ('RUNNING','INTERRUPTED','COMPLETED'))=(started_at IS NOT NULL))`
- `CHECK ((state IN ('CANCELLED','INTERRUPTED','COMPLETED'))=(ended_at IS NOT NULL))`
- `CHECK (started_at IS NULL OR started_at>=prepared_at)`
- `CHECK (ended_at IS NULL OR ended_at>=GREATEST(prepared_at,started_at))`

### `custody_events`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `specimen_id` | `uuid` | `NOT NULL` |
| `processing_id` | `uuid` | `NULL` |
| `kind` | `custody_kind` | `NOT NULL` |
| `actor_staff_id` | `uuid` | `NOT NULL` |
| `source_department_id` | `uuid` | `NOT NULL` |
| `destination_department_id` | `uuid` | `NOT NULL` |
| `rejection_reason` | `specimen_rejection` | `NULL` |
| `occurred_at` | `timestamptz(3)` | `NOT NULL` |
| `recorded_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- FK `(hospital_id,specimen_id)` → `specimens(hospital_id,id)`
- FK `(hospital_id,specimen_id,processing_id)` → `processing_runs(hospital_id,specimen_id,id)`
- FK `(hospital_id,actor_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,source_department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- FK `(hospital_id,destination_department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- `CHECK ((kind='PROCESSED')=(processing_id IS NOT NULL))`
- `CHECK ((kind='REJECTED')=(rejection_reason IS NOT NULL))`
- `CHECK (isfinite(occurred_at) AND occurred_at<=recorded_at)`

### `results`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `order_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL UNIQUE` |
| `processing_id` | `uuid` | `NOT NULL UNIQUE` |
| `test_revision_id` | `uuid` | `NOT NULL` |
| `latest_number` | `integer` | `NOT NULL DEFAULT 0 CHECK (latest_number>=0)` |
| `effective_number` | `integer` | `CHECK (effective_number>0)` |

- `UNIQUE (hospital_id,id,test_revision_id)`
- FK `(hospital_id,order_id,item_id,test_revision_id)` → `order_items(hospital_id,order_id,id,test_revision_id)`
- FK `(hospital_id,order_id,item_id,processing_id)` → `processing_runs(hospital_id,order_id,item_id,id)`
- `CHECK (effective_number IS NULL OR effective_number<=latest_number)`
- FK `(hospital_id,id,effective_number)` → `result_releases(hospital_id,result_id,number)` (`laboratory_effective_release_fk`)

### `result_versions`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `result_id` | `uuid` | `NOT NULL` |
| `test_revision_id` | `uuid` | `NOT NULL` |
| `number` | `integer` | `NOT NULL CHECK (number>0)` |
| `replaces_number` | `integer` | `CHECK (replaces_number>0)` |
| `correction_reason` | `correction_reason` | `NULL` |
| `recorded_by_staff_id` | `uuid` | `NOT NULL` |
| `recorded_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id,test_revision_id)`
- `UNIQUE (hospital_id,result_id,number)`
- `UNIQUE (hospital_id,result_id,number,id)`
- `UNIQUE (hospital_id,id)`
- FK `(hospital_id,result_id,test_revision_id)` → `results(hospital_id,id,test_revision_id)`
- FK `(hospital_id,recorded_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((replaces_number IS NULL)=(correction_reason IS NULL))`
- `CHECK (replaces_number IS NULL OR replaces_number<number)`
- FK `(hospital_id,result_id,replaces_number)` → `result_releases(hospital_id,result_id,number)` (`laboratory_correction_previous_release_fk`)

### `result_values`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `version_id` | `uuid` | `NOT NULL` |
| `test_revision_id` | `uuid` | `NOT NULL` |
| `component_id` | `uuid` | `NOT NULL` |
| `kind` | `value_kind` | `NOT NULL` |
| `numeric_value` | `decimal(38,18)` | `CHECK (numeric_value NOT IN ('NaN','Infinity','-Infinity'))` |
| `text_value` | `varchar(240)` | `CHECK (text_value<>'' AND text_value !~ '[[:cntrl:]]')` |
| `unit` | `varchar(32)` | `NULL` |

- `UNIQUE (hospital_id,version_id,component_id)`
- FK `(hospital_id,version_id,test_revision_id)` → `result_versions(hospital_id,id,test_revision_id)`
- FK `(hospital_id,test_revision_id,component_id,kind)` → `components(hospital_id,test_revision_id,id,kind)`
- `CHECK ((kind='NUMERIC' AND numeric_value IS NOT NULL AND text_value IS NULL) OR (kind<>'NUMERIC' AND numeric_value IS NULL AND text_value IS NOT NULL AND unit IS NULL))`

### `result_submissions`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `version_id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `task_id` | `uuid` | `NULL` |
| `workflow_verification_id` | `uuid` | `UNIQUE` |
| `submitted_by_staff_id` | `uuid` | `NOT NULL` |
| `submitted_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,version_id)`
- FK `(hospital_id,version_id)` → `result_versions(hospital_id,id)`
- FK `(hospital_id,task_id,workflow_verification_id)` → `hospitalflow_workflow.task_verifications(hospital_id,task_id,id)`
- FK `(hospital_id,submitted_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((task_id IS NULL)=(workflow_verification_id IS NULL))`

### `result_verifications`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `version_id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `approved` | `boolean` | `NOT NULL` |
| `rejection_reason` | `verification_rejection` | `NULL` |
| `verified_by_staff_id` | `uuid` | `NOT NULL` |
| `verified_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,version_id,approved)`
- FK `(hospital_id,version_id)` → `result_submissions(hospital_id,version_id)`
- FK `(hospital_id,verified_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (approved=(rejection_reason IS NULL))`

### `result_releases`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `result_id` | `uuid` | `NOT NULL` |
| `version_id` | `uuid` | `NOT NULL UNIQUE` |
| `number` | `integer` | `NOT NULL CHECK (number>0)` |
| `approved` | `boolean` | `NOT NULL DEFAULT true CHECK (approved)` |
| `important` | `boolean` | `NOT NULL` |
| `released_by_staff_id` | `uuid` | `NOT NULL` |
| `released_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,result_id,number)`
- FK `(hospital_id,result_id,number,version_id)` → `result_versions(hospital_id,result_id,number,id)`
- FK `(hospital_id,version_id,approved)` → `result_verifications(hospital_id,version_id,approved)`
- FK `(hospital_id,released_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `acknowledgments`

| Kolona | Tipi PostgreSQL | Kufizimet e kolonës ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `release_id` | `uuid` | `NOT NULL` |
| `acknowledged_by_staff_id` | `uuid` | `NOT NULL` |
| `acknowledged_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,release_id,acknowledged_by_staff_id)`
- FK `(hospital_id,release_id)` → `result_releases(hospital_id,id)`
- FK `(hospital_id,acknowledged_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

## Indekset dhe kufizimet PostgreSQL

| Indeksi i deklaruar | Kolonat | Efekti |
| --- | --- | --- |
| `laboratory_orders_encounter_idx` | `orders(hospital_id,encounter_id)` | Mbështet kërkimin dhe historikun sipas kontekstit. |
| `laboratory_orders_department_idx` | `orders(hospital_id,department_id,ordered_at)` | Mbështet kërkimin dhe historikun sipas kontekstit. |
| `laboratory_one_current_specimen` | `specimen_items(hospital_id,item_id)` | `WHERE ended_at IS NULL` |
| `laboratory_one_effective_run` | `processing_runs(hospital_id,item_id)` | `WHERE state<>'CANCELLED'` |
| `laboratory_custody_stage_once` | `custody_events(hospital_id,specimen_id,kind)` | `WHERE processing_id IS NULL` |
| `laboratory_custody_process_once` | `custody_events(processing_id)` | `WHERE processing_id IS NOT NULL` |
| `laboratory_custody_history_idx` | `custody_events(hospital_id,specimen_id,occurred_at)` | Mbështet kërkimin dhe historikun sipas kontekstit. |
| `equipment_one_active_reservation` | Rezervimet kanonike sipas spitalit dhe asetit | Indeks ekzistues unik me `released_at IS NULL`. Qëllimi laboratorik e ndan portën me Transport dhe Maintenance. |

Çelësat primarë dhe `UNIQUE` në fjalor krijojnë indekset e tyre. FK-të kompozite mbajnë të njëjtin spital në porosi, artikuj, mostra, përpunim, komponentë, rezervim dhe publikim. `laboratory_protect` kufizon kolonat që mund të kalojnë në gjendjen pasardhëse dhe kontrollon monotoninë e versionit. `laboratory_no_truncate` mbron të 18 tabelat. Trigger-i i detyrave kërkon një porosi me departament të njëjtë dhe evidencën e anulimit ose publikimit për gjendjet terminale. Prisma nuk përfaqëson njësoj RLS, grantet, trigger-at, CHECK-et dhe indekset e pjesshme. Prandaj verifikimi i katalogut PostgreSQL plotëson `migrate diff`.
Migrimi e shton `LABORATORY` në tipin ekzistues dhe e vendos kontrollin e lidhjes me kërkesën përmes `purpose::text`. PostgreSQL 18 e lejon përdorimin e vlerës së re si enum vetëm pasi transaksioni i ndryshimit është commit-uar. Operacioni i ekzekutimit me enum fillon pas migrimit. [PostgreSQL 18, ALTER TYPE](https://www.postgresql.org/docs/18/sql-altertype.html)

## Rolet, konteksti dhe RLS

Të gjitha kodet e lejeve në matricën më poshtë kanë parashtesën `laboratory.`. Shtohen **24 leje** dhe **48 lidhje me role**. Inventari total pas migrimit ka **23 role**, **228 leje**, **531 lidhje** dhe **152 tabela të domenit**.

| Roli ekzistues | Prapashtesat e lejeve |
| --- | --- |
| `HOSPITAL_ADMIN` | `catalog.manage`, `catalog.read` |
| `DEPARTMENT_ADMIN` | `catalog.manage`, `catalog.read` |
| `DOCTOR` | `catalog.read`, `order.read`, `specimen.register`, `specimen.replace`, `specimen.collect`, `specimen.handover`, `result.read.released`, `result.acknowledge`, `history.read`, `order.create`, `order.cancel` |
| `NURSE` | `catalog.read`, `order.read`, `specimen.register`, `specimen.replace`, `specimen.collect`, `specimen.handover`, `result.read.released`, `result.acknowledge`, `history.read` |
| `HEAD_NURSE` | `catalog.read`, `order.read`, `specimen.register`, `specimen.replace`, `specimen.collect`, `specimen.handover`, `result.read.released`, `result.acknowledge`, `history.read` |
| `LABORATORY_STAFF` | `catalog.read`, `order.read`, `order.review`, `order.complete`, `specimen.receive`, `specimen.evaluate`, `processing.assign`, `processing.accept`, `processing.execute`, `equipment.reserve`, `result.record`, `result.verify`, `result.release`, `result.correct`, `history.read` |

| Konteksti | Kushti efektiv |
| --- | --- |
| Të gjithë aktorët e aplikacionit | Identitet i verifikuar për transaksionin, profil aktiv, spital aktiv, anëtarësi aktive, staf aktiv dhe leje efektive. |
| Konfigurim i llojeve të mostrës | `HOSPITAL_ADMIN` në spital. |
| Konfigurim i testit dhe publikim i revizionit | `HOSPITAL_ADMIN` ose `DEPARTMENT_ADMIN` në departamentin laboratorik. |
| Lexim i katalogut dhe komponentëve | Personel me leje katalogu në spital. Informacion katalogu dhe revizioni i kërkuar. |
| Urdhërim dhe anulim artikulli | `DOCTOR` në departamentin burimor dhe ekipin aktiv të episodit. |
| Kujdestari burimore dhe zëvendësim | `DOCTOR`, `NURSE`, `HEAD_NURSE` në burim dhe ekipin aktiv. |
| Shqyrtim, pranim mostre, caktim dhe mbyllje | `LABORATORY_STAFF` me caktim aktiv në laboratorin e porosisë. Ofertuesi i caktimit është tjetër nga tekniku. |
| Përpunim, rezervim dhe regjistrim | Punonjësi i laboratorit i caktuar dhe me detyrën e pranuar. Kontrollet teknike shtohen për pajisjet. |
| Korrigjim | Punonjësi i laboratorit që regjistroi përpunimin e caktuar, me autorizim ende efektiv dhe episod aktiv. |
| Verifikim dhe publikim | Laboratori i porosisë, specializimi i revizionit aktiv dhe caktim aktiv i specializimit. Verifikuesi dhe publikuesi duhet të jenë të ndryshëm nga autori i versionit. |
| Leximi klinik dhe pranimi | Mjek, infermier ose kryeinfermier me kontekstin aktiv të Care. Vlerat dalin vetëm nëpërmjet publikimeve. |
| Historiku | Care aktiv ose laborator në departamentin e porosisë. Auditi i dhënë në projeksion përmban llojin, kohën dhe identifikuesit minimalë. |

| Tabelat ose projeksionet | RLS dhe hyrja |
| --- | --- |
| Të 18 tabelat `hospitalflow_laboratory` | RLS aktive. Politika restriktive `laboratory_runtime_deny` përdor `USING (false) WITH CHECK (false)`. Runtime ka zero grante direkte. |
| `hospitalflow_workflow.service_requests` dhe `tasks` | Politikat ekzistuese përdorin filtrat `read_request` dhe `read_task`, të cilët përjashtojnë laboratorin nga projeksioni gjenerik. |
| Leximi i autorizuar | `read_catalog`, `read_components`, `read_order`, `read_items`, `read_specimens`, `read_custody`, `read_released`, `review_versions`, `read_history`. Listat historike marrin kufi 1–100 dhe offset jo negativ, me parazgjedhje 0. |
| Mutacionet | Funksione të përzgjedhura `SECURITY DEFINER` me `search_path = pg_catalog, pg_temp`, objekte të kualifikuara dhe kontrolle të shprehura. Funksionet gjenerike të workflow-t refuzojnë kërkesën e menaxhuar. |

| Roli në PostgreSQL | Privilegjet laboratorike |
| --- | --- |
| Pronari i migrimit | Vendos skemën dhe ekzekuton funksionet si owner. Roli i provës ka `NOSUPERUSER NOBYPASSRLS`. Trigger-at e historikut zbatohen edhe për DML të pronarit. |
| `hospitalflow_runtime` | `USAGE` mbi skemën dhe enum-et e nënshkrimeve. `EXECUTE` në **34** hyrje të emërtuara. Për përdorim kërkohet identiteti i transaksionit. |
| `hospitalflow_identity_sync`, `anon`, `authenticated`, `PUBLIC` | Pa grante të laboratorit për skemë, tabela, funksione ose tipe. |
| Hyrje private | Asistuesit, trigger-at, kontrolli i rezervimit dhe implementimet e brendshme të workflow-t nuk janë pjesë e listës runtime. |

## Transaksionet, konkurenca dhe auditimi

`DatabaseService.transactionAs` vendos kontekstin e identitetit për transaksionin. Autoriteti i ri e kontrollon kontekstin përpara kyçjes së porosisë, pastaj operacioni kontrollon aktorin, rolin, gjendjen dhe `expected`. Rendi i punës së porosisë është episod i kyçur dhe pacient i stabilizuar, prind workflow, porosi laboratorike, pastaj rreshtat e varur të artikullit, mostrës, përpunimit ose rezultatit. Rrjedha me pajisje merr aset kanonik dhe pastaj rezervimin. Identitetet e artikullit, mostrës dhe versionit mund të lexohen për të gjetur prindin. Rreshtat historikë nuk ricaktohen në prind tjetër. Stafi i përfshirë dhe specializimi verifikohen me kyçje sipas kontratave ekzistuese. Katalogu merr departamentin para testit dhe tipi i mostrës fiksohet gjatë publikimit. Kufizimi teknik mbetet te kyçi i asetit dhe indeksi ekskluziv. Urdhrat e shumtë në të njëjtin episod serializohen. `40001` kërkon rilexim të qëllimshëm dhe vlerësim të gjendjes para rikryerjes. `23505` sinjalizon çelës identik me përmbajtje tjetër, identitet të dyfishtë ose konflikt ekskluziviteti sipas operacionit. `23514` dhe `42501` tregojnë përkatësisht parakusht të paplotësuar dhe ndalim autoriteti.

Idempotenca ekzistuese lidhet me spital, identitet, operacion dhe UUID të klientit. Hash-i përfshin argumentet. Përsëritja me të njëjtën përmbajtje, pasi kalojnë kontrollet aktuale të identitetit dhe kontekstit, kthen identifikuesin e ruajtur. Ndryshimi i ngarkesës së të njëjtit çelës refuzohet. Çelësi, rezultati, workflow, rezervimi, auditi dhe outbox-i commit-ohen bashkë ose anulohen bashkë. Nuk ka cikël automatik të pakufizuar të riprovimit.

`laboratory.catalog.*` ka burim katalogu dhe mund të ketë `request_id` bosh. `laboratory.order.*`, `laboratory.specimen.*`, `laboratory.equipment.*`, `laboratory.processing.*` dhe `laboratory.result.*` identifikojnë burimin dhe porosinë. Auditi ruan aktorin e verifikuar, spitalin, kohën, identifikuesin e transaksionit dhe fakte të kufizuara si numri i versionit, arsyeja e koduar ose ID e evidencës. Caktimi, pranimi dhe varësia mbajnë gjithashtu auditin natyror të workflow-t. `equipment.laboratory.attention_required` identifikon rezervimin e nisur dhe id-në e kufizimit. Outbox-i ekzistues përdor `schema_version=1`, event ID, spitalin, tipin, `requestId` kur zbatohet dhe `resourceId`. Nuk mbart as vlera të rezultateve, as emra apo identifikues pacientësh. Komunikimi me marrësin, dërgimi, dështimi dhe retry i jashtëm mbeten punë e veçantë.

## Tipat e kontrolluar

| Enum | Vlerat |
| --- | --- |
| `value_kind` | `NUMERIC`, `CODED`, `QUALITATIVE`, `TEXT` |
| `specimen_state` | `REGISTERED`, `COLLECTED`, `HANDED_OVER`, `IN_TRANSIT`, `RECEIVED`, `ACCEPTED`, `REJECTED` |
| `custody_kind` | `REGISTERED`, `COLLECTED`, `HANDED_OVER`, `IN_TRANSIT`, `RECEIVED`, `ACCEPTED`, `REJECTED`, `PROCESSED` |
| `specimen_rejection` | `IDENTITY_UNRESOLVED`, `TYPE_MISMATCH`, `DOCUMENTATION_MISSING`, `REVIEW_REQUIRED` |
| `processing_state` | `PREPARED`, `RUNNING`, `COMPLETED`, `INTERRUPTED`, `CANCELLED` |
| `cancellation_reason` | `ORDERING_REVIEW`, `SPECIMEN_UNAVAILABLE`, `DUPLICATE_REQUEST` |
| `correction_reason` | `VALUE_CORRECTION`, `DOCUMENTATION_CORRECTION`, `VERIFIER_REQUEST` |
| `verification_rejection` | `VALUE_REVIEW`, `EVIDENCE_REVIEW`, `DOCUMENTATION_REVIEW` |

## Kontratat ndërmjet moduleve

Çdo lidhje me pacientin duhet të vërtetojë spitalin, pacientin dhe episodin së bashku. Një dështim i autorizimit përfundon pa ndryshim. Një konflikt versioni kërkon rilexim. Asnjë integrim i shtyrë nuk shkruan rreshta të rinj apo dërgon evente.

| Integrimi dhe statusi | Burimi dhe destinacioni | Autoriteti, tenant-i dhe minimizimi | Transaksioni, kyçja, eventi dhe dështimi |
| --- | --- | --- | --- |
| Pacientë dhe personel, **implementuar** | `patients`, `encounters`, `care_team_assignments`, `staff` → `orders`, kujdestari dhe rezultat | Identitet në spital, pacient dhe episod aktiv, staf në Care ose laborator. Vetëm ID-të e nevojshme në porosi. | Episodi dhe pacienti para workflow-t. `laboratory.order.created` vetëm pas validimit. Përsëritje sipas çelësit të porosisë. Dështimi anulon të gjitha shkrimet. |
| Koordinimi mjek–infermier, **pjesor** | Ekipi Care dhe rezultati i publikuar → projeksioni dhe `acknowledgments` | Vetëm ekipi aktual në të njëjtin episod dhe spital. Roli infermieror nuk autorizon urdhërimin. | Kyçet episodi, prindi dhe porosia. `laboratory.result.acknowledged` lidhet me publikimin aktual. Pas ndryshimit të publikimit kërkohet pranim i ri. Detyra e ndjekjes kërkon vendim të veçantë. |
| Vizitat, **pjesor** | Specializimet ekzistuese të Care nga P02.07 → revizioni i testit dhe verifikuesi. Termini → porosia është kontratë e shtyrë. | Spital dhe specializim aktiv. Nuk kopjohet slot-i, pacienti ose orari. | Kyçje e specializimit gjatë publikimit dhe verifikimit. `laboratory.result.verified` vetëm pas kontrollit. Urdhri nga një termin i ardhshëm kërkon lidhje të autorizuar, idempotencë dhe ndarje të qartë të cikleve. |
| Transporti i brendshëm, **pjesor** | Porosia laboratorike → kërkesë transporti e veçantë për një destinacion të vlefshëm të Org. Aset i përbashkët → rezervime kanonike. | Origjina e kujdesit dhe Transport verifikojnë pacientin, episodin, spitalin, vendndodhjen dhe destinacionin. Cikli i mostrës qëndron në laborator. | Rrjedhat kyçin episodin dhe prindin e vet para asetit. Një aset lejon një rezervim aktiv. Transporti i përkohshëm mban shtratin sipas P02.10.02. Eventet laboratorike dhe të transportit kanë çelësa të veçantë. Përfundimi i udhëtimit nuk ndryshon fazën e mostrës ose porosisë. Kërkesa e ndërlidhur dhe segmenti i kthimit kërkojnë vendim të veçantë. |
| Pajisjet dhe mirëmbajtja, **implementuar** | Aseti, aftësia, kufizimi dhe rezervimi → `processing_runs` | Aset kanonik në të njëjtin spital, departamenti laboratorik kujdestar dhe lejimi teknik aktual. Rezervimi është i menjëhershëm dhe ekskluziv. | Pas prindit kyçet aseti, pastaj rezervimi. Acquire dhe release ndajnë transaksionin e përpunimit. `laboratory.equipment.*` dhe kufizimi i pajisjeve kanë ID të ndërlidhur. Pas ndryshimit teknik fillimi ose përfundimi bllokohet. Rikuperimi përjashtimor mbetet i shtyrë. |
| Emergjenca, **shtyrë** | Rasti ose dorëzimi i autorizuar → porosi e veçantë pas pranimit nga Care | Identiteti, tenant-i dhe episodi pritës duhen rivërtetuar. Transferimi i rastit nuk jep autoritet për porosi. | Kontrata e ardhshme merr kyçjen sipas Care para workflow-t. Lidhja kërkon identifikues të qëndrueshëm, idempotencë dhe event të kontrolluar. Dështimi nuk ndryshon transferimin e emergjencës. |
| Workflow i përbashkët, **implementuar** | `service_requests`, `tasks`, `task_assignments`, `task_dependencies`, `task_verifications` ↔ porosi, artikuj dhe dërgime | Aktorët laboratorikë marrin vetëm autoritetin sipas rolit dhe departamentit. Gjurmët gjenerike nuk ekspozojnë rezultatet. | Gjendjet kontrollohen me kyçin e kërkesës dhe versionin e porosisë. Ndryshimet dhe eventet natyrore commit-ohen me evidencën laboratorike. Eskalimi specifik i laboratorit kërkon kontratë të veçantë. |
| Radiologjia, **shtyrë** | Porositë e ardhshme → Care, Workflow dhe regjistri kanonik i njëjtë | Kërkohen role, kontekst, revizion i ekzaminimit dhe autorizim i veçantë. Kriteret teknike duhen miratuar. | Në rezervimet aktuale vlen kyçi i asetit. Zgjerimi me intervale duhet të projektohet dhe verifikohet në portën e përbashkët. Asnjë event radiologjik nuk gjenerohet nga laboratori. |
| Audit dhe njoftime, **pjesor** | Publikimi i rëndësishëm dhe auditimi → rekorde outbox | Spital, tip dhe referenca minimale. Marrësi i ardhshëm duhet të autorizohet për versionin e saktë. | Audit dhe outbox commit-ohen së bashku. Konsumatori duhet të përdorë event ID për deduplikim. Dështimi i botimit të ardhshëm lë gjendje të gjurmueshme. Gjendja e dërgimit dhe pranimi klinik ruhen veçmas. |

## Gjurmueshmëria LB-01–LB-13

Provat përdorin hyrjet Prisma me rol runtime në PostgreSQL 18. Emrat LB-xx identifikojnë kërkesën e paketës. Për të gjitha rreshtat, duhet një shërbim i ardhshëm NestJS për kontratën e transportit të të dhënave dhe një rrjedhë mobile me autorizim, validim dhe gjendje gabimi. Asnjë rresht nuk varet nga LIS për mbështetjen aktuale të databazës. [Provat `laboratory.db-spec.ts`](../../backend/test/database/laboratory.db-spec.ts)

| ID | Entitetet, operacioni dhe aktori | Pranimi dhe prova | Zgjerimi i shtyrë |
| --- | --- | --- | --- |
| LB-01 | `tests`, revizionet, komponentët, `read_catalog`, `read_components`. Lexuesi i katalogut dhe konfiguruesi i autorizuar. | Teste aktive, tipe të sakta, përzgjedhje lokale dhe ruajtje e revizionit të vjetër. Provat e katalogut të vlefshëm dhe të pavlefshëm. | Validim klinik, LOINC dhe UCUM, katalog mobile. |
| LB-02 | `orders`, `order_items`, `create_order` me mjek të caktuar. | Disa teste, përputhje e pacientit/episodit, role dhe tenant, hash i rikryerjes. Prova LB-02 dhe provat e rollback e konkurencës së episodit. | Formulari mobile dhe referenca e ardhshme e jashtme. |
| LB-03 | `review_order`, `tasks`, `task_dependencies` me laboratorin e porosisë. | Statusi dhe artikuj të pavarur, version dhe varësi. Provat LB-03 dhe të anulimit. | Radha në UI dhe politika e përparësive klinike. |
| LB-04 | `custody_events`, `transition_specimen` me `COLLECTED` dhe Care burimor. | Ngjarje e veçantë, koha kronologjike, aktori dhe refuzimi i fazës së gabuar. Prova LB-04–07. | Protokollet dhe evidenca fizike. |
| LB-05 | `specimens`, `specimen_items`, `register_specimen`, `replace_specimen` me Care burimor. | Identitet unik, lidhje të së njëjtës porosi, zëvendësim me histori. Provat LB-04–07 dhe garat për regjistrim/zëvendësim. | Barkod real, skanim, alikuota dhe identifikues i jashtëm. |
| LB-06 | `transition_specimen` me `RECEIVED` nga laboratori destinacion. | Verifikim i identifikuesit, rol dhe fazë. Pranimi klinik është hap i veçantë. Prova LB-04–07. | Barazimi i leximit të etiketës dhe partneri logjistik. |
| LB-07 | `transition_specimen` me `ACCEPTED` ose `REJECTED` nga laboratori. | Arsye e koduar, ruajtje e refuzimit, konkurencë me një vendim dhe ndalim i përpunimit të mostrës së refuzuar. | Kritere të miratuara dhe dispozicion përjashtimor. |
| LB-08 | `processing_runs`, `prepare_processing`, `start_processing`, `finish_processing` me teknikun e caktuar. | Mostër e pranuar, autorizim teknik, rezervim unik dhe ndërprerje e gjurmueshme. Provat LB-08, Transport dhe Maintenance. | Pajisje reale, kalibrim, rikuperim dhe intervale. |
| LB-09 | `results`, `result_versions`, `result_values`, `record_result` dhe `submit_result` nga tekniku i caktuar. | Vlera e saktë, zero kundrejt mungesës, plotësimi i detyrueshëm dhe izolimi i draftit. Prova LB-09. | UI e futjes dhe validim i matjeve të importuara. |
| LB-10 | `result_verifications`, `verify_result` nga specialist aktiv i ndryshëm nga autori. | Vendim i pavarur, version i saktë, arsye refuzimi dhe lidhje me workflow. Prova LB-10–11. | Licenca profesionale dhe politika e spitalit. |
| LB-11 | `result_releases`, `release_result` nga specialist aktiv i ndryshëm nga autori. | Vetëm miratimi ekzakt publikohet. Publikimi përcakton versionin efektiv. Provat LB-10–11 dhe gara e publikimit. | Marrësi pas daljes, botimi te pacienti dhe dërgimi i njoftimeve. |
| LB-12 | `result_versions`, publikimi ekzakt paraardhës, `correct_result` dhe rrjedha e verifikimit. | Lidhje, arsye, versione të pandryshueshme, botim i ndarë dhe pranim i pavarur. Provat LB-12–13 dhe garat e korrigjimit. | Rakordim i vendimeve klinike dhe mesazhe korrigjimi LIS. |
| LB-13 | `read_history`, `read_custody`, `read_released`, `review_versions`. Lexim sipas rolit dhe kontekstit. | Histori me faqe, vlera sipas lejes dhe publikimit, ndarje e tenant-it, audit dhe outbox të mbrojtur. Provat LB-12–13 dhe RLS. | UI historike, politika arkivore dhe integrimi LIS. |

## Kontrata e ardhshme LIS

Çdo lidhje do të ketë `source_system` në spitalin e autorizuar dhe identifikues të jashtëm të tipizuar. Porosia e jashtme lidhet me `orders.id`, identifikuesi i pranimit me `specimens.id` dhe rezultati i jashtëm me `results.id`, numrin dhe UUID-në e versionit. Identitetet e burimit kanë hapësirë sipas spitalit dhe sistemit. UUID-të e brendshme mbeten identitete relacionale.

Identifikuesi i mesazhit të jashtëm duhet të jetë unik sipas spitalit dhe sistemit. Përsëritja me të njëjtin hash duhet të sjellë lidhjen e mëparshme. Përmbajtja konfliktuale për të njëjtin mesazh, renditja e kundërt, hartëzimi i paplotë dhe përputhja e pasigurt e pacientit kërkojnë karantinë dhe shqyrtim të autorizuar. Rezultatet e marra duhet të dëshmojnë porosinë, mostrën, versionin burimor dhe hartëzimin. Nuk përdoren përputhje automatike vetëm sipas emrit. Ngarkesat mbahen me qasje të kontrolluar, politikë ruajtjeje dhe audit të minimalizuar. Importi, verifikimi dhe publikimi mbeten hapa të veçantë. Zbatimi kërkon specifikim, autentikim të integrimit, kontratë të versionuar dhe prova të pavarura.

| Koncepti i planifikimit FHIR R4 | Entitetet lokale |
| --- | --- |
| ServiceRequest | Porosia dhe artikujt e saj, identifikuesi, kërkuesi dhe konteksti i pacientit. [HL7 ServiceRequest](https://hl7.org/fhir/R4/servicerequest.html) |
| Specimen | Mostra, identifikuesi, tipi dhe evidencat e matura të kujdestarisë. [HL7 Specimen](https://hl7.org/fhir/R4/specimen.html) |
| Observation | Vlerat e versionit me komponentë dhe njësi, me hartëzim të autorizuar. [HL7 Observation](https://hl7.org/fhir/R4/observation.html) |
| DiagnosticReport | Grupi i rezultateve të publikuara dhe gjurma e ndryshimit. [HL7 DiagnosticReport](https://hl7.org/fhir/R4/diagnosticreport.html) |

Këto janë pika për analizë të ndërveprimit. Profili FHIR, LOINC, UCUM, mesazhet HL7, transporti i jashtëm dhe pajtueshmëria duhen përcaktuar dhe verifikuar para një integrimi.

## Regjistri i kërkesave të mbetura

| Gjendja | Kërkesa |
| --- | --- |
| Implementuar dhe testuar në DB | Katalog i versionuar, porosi dhe artikuj, identitet dhe kujdestari e mostrës, përpunim dhe portë ekskluzive, vlera, verifikim, publikim, korrigjim, pranim, evidencë, audit dhe outbox. |
| Pjesor | Specializimi i brendshëm është zbatuar. Verifikimi i licencës profesionale mbetet i shtyrë. Shenjimi dhe ngjarja e rëndësisë janë zbatuar. Politika e marrësit të verifikuar, dërgimi dhe dorëzimi mbeten të shtyra. |
| Bllokuar me sjellje të kontrolluar | Pajisja e ndërprerë pret dispozicion të autorizuar duke mbajtur rezervimin. Mbyllja me workflow të hapur ose korrigjim të pazgjidhur refuzohet. Përgjegjësia e rezultateve të vonuara pas mbylljes kërkon politikë të miratuar. |
| Shtyrë | Katalogu i miratuar i testeve, terminologjia profesionale, intervalet e validuara, protokollet e mbledhjes, trajtimit, ruajtjes dhe disponimit, alikuotat, mostra të shumëfishta për test dhe ritestimi operacional. |
| Shtyrë | Barkodi dhe skanimi real, LIS, pajisjet reale, kalibrimi, certifikimi teknik, kontrolli i cilësisë, përpunimi në seri dhe rezervimi i intervaleve. |
| Shtyrë | Rakordimi klinik pas korrigjimit, përgjegjësia pas daljes, publikimi te pacienti, gjurmimi i komunikimit, ndërfaqet mobile, API-ja e dedikuar NestJS dhe sinkronizimi offline. |
| Paprovuar | Mostra fizike, pajisje reale, rrjedha me profesionistë, klinika, operimi në prodhim dhe pajtueshmëria rregullatore. |

Regjistri shton këto pika në backlog-un ekzistues. Referencat historike të Care, Coordination, Equipment dhe Transport ruhen në dokumentet e tyre. [Përmbledhja e arkitekturës](overview.md)

## Varësitë për P02.10.05

P02.10.05 — Radiology Coordination është paketa vijuese në hartë dhe kërkon miratim të veçantë. Parakushtet janë autorizimi i radiologjisë mbi Care dhe ekipin e episodit, identiteti i porosisë dhe versionimi, përdorimi i aseteve kanonike dhe i portës së vetme ekskluzive, përkufizimi i intervaleve nëse autorizohen, siguria teknike dhe ndarja ndërmjet regjistrimit, verifikimit, publikimit, korrigjimit dhe pranimit. Testet e një pakete të ardhshme duhet të provojnë konkurencën me transportin, laboratorin dhe mirëmbajtjen në të njëjtin aset kur kategoritë dhe aftësitë e lejojnë.

## Regjistri i validimit më 2 dhjetor 2026

Mjedisi i izoluar përdori PostgreSQL **18.0**, Node **24.22.1**, npm **11.19.1** dhe Prisma CLI, Client dhe Adapter PG **7.10.1**. Gjithsej kaluan **332 prova**. **305** i përkasin bazës paraprake. **27** janë prova të reja të laboratorit. Regjistri PostgreSQL kaloi me 13 skedarë dhe **307** prova.

| Komanda ose prova | Dalja | Rezultati |
| --- | --- | --- |
| `npm.cmd run build` | 0 | Ndërtimi NestJS dhe gjenerimi paraprak i klientit kaluan. |
| `npm.cmd test` | 0 | 20 unit në 3 skedarë. |
| `npm.cmd run test:e2e` | 0 | 5 E2E në 1 skedar. |
| `npm.cmd run lint` | 0 | Lint backend pa gjetje në ekzekutimin final. |
| `node node_modules/typescript/bin/tsc --noEmit` në `backend` dhe `mobile` | 0 dhe 0 | Kontrolli i tipeve kaloi në të dyja. |
| `node node_modules/prisma/build/index.js validate` | 0 | Skema Prisma është e vlefshme. |
| `npm run prisma:generate` nga skriptet e build/test | 0 | Klienti u gjenerua me modelet laboratorike. |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>` | 0 | 280 prova ekzistuese dhe 27 të reja në PostgreSQL 18 të izoluar. |
| `prisma migrate deploy` nga zero dhe nga P02.10.03, pastaj përsëritje | 0 | 13 migrime, pa migrime në pritje në përsëritje. U ruajtën identiteti kanonik, rreshtat dhe rezervimet ekzistuese të provës. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` në fixture | 0 | Skema e vendosur përputhet me Prisma. |
| Provat e katalogut PostgreSQL dhe RLS | Kaluan | 18 politika restriktive, 4 indekse unike të pjesshme të laboratorit, grante të kufizuara dhe deny pas granteve të përkohshme të tabelës. |
| Provat e mostrës, rezultatit dhe konkurencës | Kaluan | Kujdestari dhe zëvendësim i gjurmueshëm, versionim ekzakt, një publikim efektiv, verifikim i pavarur dhe vetëm një rezervim aktiv për aset ndërmjet domeneve. |
| Provat commit dhe rollback | Kaluan | Identiteti i transaksionit izolohet. Porosia, workflow, rezervimi, auditi, outbox-i dhe idempotenca zhbëhen atomikisht në dështim. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-fund` | 0 dhe 0 | Runtime i izoluar ngarkoi modelet laboratorike dhe Adapter PG, me HTTP `/health` 200 dhe `/health/ready` 503 me URL sintetike të padisponueshme. |
| `npm.cmd audit --json` | 0 | 0 gjetje, nga 0 në bazën e raportuar P02.10.03. |
| `npm.cmd audit --omit=dev --json` | 0 | 0 gjetje në varësitë e prodhimit, nga 0 në bazën e raportuar. |
| `git diff --check` dhe `git status --short --branch` | 0 dhe 0 | Dega `feature/hospitalflow-one-architecture`, me ndryshimet e mëparshme dhe të kësaj pakete lokale. Git raportoi njoftime të konvertimit të fundrreshtave për skedarë të gjurmuar. |

Regjistri PostgreSQL zgjati **322,76 s** në kohë muri, me deri në tre worker-a. Kohët e matura të trupave të 307 provave, pa përgatitjen dhe mbylljen e fixture-ve, bëjnë **99,80 s** si shumë. Fixture laboratorike u përgatit për **55,01 s**, përfshirë **2,08 s** për migrimin inkremental. Trupat e 27 provave laboratorike zunë **13,39 s** gjithsej dhe skedari zgjati **81,22 s** me ciklin e fixture-s. Këto janë kohë të provave sintetike.

Përpjekja fillestare e testit laboratorik u ndal në fixture me `42883`. U korrigjua nënshkrimi i thirrjes së regjistrimit të pajisjes për të përfshirë emrin. Ekzekutimi pasues nxori dy pritshmëri të pasakta në test. Emri i indeksit u përputh me katalogun dhe prova e garës së mbylljes pranoi kodin e refuzimit sipas fazës në të cilën fiton transaksioni tjetër. Prova ruan kushtin që vetëm njëra palë përfundon dhe verifikon gjendjen e ruajtur. Auditët npm fillestarë morën gabim të qasjes në regjistër. Të dyja komandat kaluan pas ekzekutimit me qasjen e miratuar.

## Migrimet dhe skedarët

Të **12 SHA-256** paraprake u krahasuan me raportin P02.10.03 dhe me historikun e vendosjes inkrementale. Vlera SHA-256 për migrimin e 13-të është `9c1490789eb5808b1e9fa3444763135a7c9ceaba5b110f138729b586fffb84c1`. Prisma Migrate mbetet historia autoritative. [SHA-256 historike të P02.10.03](equipment-and-maintenance.md#historiku-dhe-sha-256)

| Ndryshimi | Skedarët |
| --- | --- |
| Të rinj | [Migrimi SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql), [provat laboratorike](../../backend/test/database/laboratory.db-spec.ts) dhe ky dokument. |
| Prisma dhe fixture | [`schema.prisma`](../../backend/prisma/schema.prisma), [`postgres-fixture.ts`](../../backend/test/database/postgres-fixture.ts). |
| Regresioni ekzistues | Në `backend/test/database`, skedarët `hospital`, `care`, `workflow`, `coordination`, `appointment`, `ambulance`, `cleaning`, `emergency`, `transport` dhe `equipment` me prapashtesën `.db-spec.ts`. Pritshmëritë e historikut dhe të inventarit përfshijnë migrimin e ri. |
| Dokumentet e përditësuara | [`AGENTS.md`](../../AGENTS.md), [`overview.md`](overview.md) dhe [README i migrimeve](../../backend/prisma/migrations/README.md). |

Validimi u kufizua te instancat e disponueshme vetëm në loopback dhe të dhënat sintetike. MVP-ja historike, tabela `public.kerkesat_pastrimit`, Supabase dhe autentikimi i menaxhuar mbeten jashtë migrimit. Ndryshimet e tjera të dukshme në `git status` janë pjesë e punës paraprake. Varësitë e backend-it ruajnë manifestin dhe lockfile-in e punës paraprake.


## Integrimi P14.03 në backend

P14.03 lidh veprimet native me NestJS dhe shton projeksione të faqosura për runtime-in e kufizuar. Klientët marrin vlerat numerike si tekst dhjetor ekzakt. Veprimet e pajisjes, versionit të rezultatit, konfirmimit dhe mbylljes ruajnë kontekstet e tyre autoritative. [Kontratat dhe provat P14.03](laboratory-management-api.md)
