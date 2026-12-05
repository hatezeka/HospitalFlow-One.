# P02.10.05 — Koordinimi radiologjik dhe rezervimet kohore të pajisjeve

## Fushëveprimi

Paketa shton bazën relacionale të radiologjisë në `hospitalflow_radiology` dhe zgjeron `hospitalflow_equipment.reservations`. Porositë radiologjike, përgatitja, transporti, ekzekutimi, referenca e studimit dhe raporti kanë cikle të veçanta. Migrimi i 14-të përdor të njëjtat burime pacienti, personeli, organizimi, workflow dhe pajisje. Prisma 7.10.1 hartëzon entitetet. Prisma Migrate regjistron historikun në `hospitalflow_meta`.

RD-01–RD-13 janë identifikuesit e propozuar nga kërkesa e miratuar. Dokumentet e punës nuk përmbanin katalog të veçantë të procedurave klinike të radiologjisë, kërkesa licencimi apo rregulla për raportet pas mbylljes së episodit. Modaliteti, kohëzgjatja, përgatitja, kërkesa për referencë studimi dhe specializimi konfigurohen sipas spitalit. Provimi përdor katalog, persona, pajisje dhe tekste sintetike.

## Pronësia e të dhënave

| Koncepti | Autoriteti i të dhënave | Roli në radiologji |
| --- | --- | --- |
| Spitali, departamenti, reparti, dhoma, kati dhe ndërtesa | `hospitalflow`, `hospitalflow_org` | Pronar i topologjisë dhe i zonës kohore. Rezervohet dhomë aktive e tipit `RADIOLOGY`. |
| Identiteti, anëtarësia, roli, leja | `hospitalflow_iam`, `DatabaseService.transactionAs` | Kontroll i identitetit të verifikuar për transaksionin dhe i kontekstit aktiv. |
| Pacienti, episodi, ekipi i kujdesit, vendndodhja, personeli dhe specializimi | `hospitalflow_care` | Porosia, evidencat dhe raporti lidhen me të njëjtin pacient dhe episod. Alokimi burimor i shtratit mbetet te Care. |
| Termine klinike | `hospitalflow_appointments` | Ripërdoret interpretimi i kohës dhe modeli `[)`. Radiologjia ka orar specifik për një artikull, pajisje, dhomë dhe operator. |
| Kërkesa, detyra, caktimi, varësitë, verifikimi | `hospitalflow_workflow` | Kategoria `RADIOLOGY_REQUEST` dhe detyra `RAD_<kodi>`. Rezervimi dhe raporti ruajnë evidenca specifike. |
| Pajisja, aftësia, vendndodhja dhe inspektimi | `hospitalflow_equipment` | Porta e vetme e rezervimit pranon intervale radiologjike dhe mirëmbajtjeje. |
| Udhëtimi dhe plani i transportit | `hospitalflow_transport` | Lidhje e saktë me planin e udhëtimit vajtje dhe kthim. |
| Dëshmia e pastrimit | `hospitalflow_cleaning` përmes politikës së destinacionit në Transport | Para nisjes me transport të lidhur, rivlerësohet politika e konfiguruar e destinacionit. |
| Orari, përgatitja, ekzaminimi, referenca dhe raporti | `hospitalflow_radiology` | Pronar i evidencave radiologjike dhe i publikimit aktual. |
| Auditi, outbox dhe idempotenca | `hospitalflow_workflow` | Të gjitha regjistrohen atomikisht me ndryshimin përkatës. |

## Katalogu dhe kërkesa

`examination_types` ka kod unik për spital dhe departament. `exam_revisions` fikson etiketën, modalitetin, kohëzgjatjen në sekonda, çiftin kategori–aftësi kanonike, specializimin dhe kërkesën për referencë studimi. Çifti duhet të jetë i konfiguruar në katalogun e pajisjeve. Katalogu mund të ketë deri në 32 kërkesa përgatitjeje për revizion, me kod, etiketë, detyrim ose opsion dhe vlefshmëri kohore kur konfigurohet. Çaktivizimi pengon porositë e reja. Artikujt historikë mbajnë revizionin e tyre.

Një mjek i caktuar në Care dhe në departamentin burimor jep përparësinë operative dhe urdhëron 1–32 artikuj të ndryshëm. Spitali, pacienti aktiv dhe episodi aktiv lidhen me FK kompozite në kërkesën e workflow-t. Radiologjia e destinacionit shqyrton secilin artikull dhe dokumenton arsyen e një refuzimi. Mjeku i autorizuar mund të anulojë një artikull të panisur pasi orari i tij të jetë zgjidhur. Caktimi i operatorit përdor ofertën dhe pranimin ekzistues të workflow-t. Caktimi i autorit të raportit është i veçantë dhe kërkon specializimin e revizionit. Kjo i lejon operatorit dhe autorit të jenë persona të ndryshëm.

## Porta e përbashkët kohore

Tre kolona nullable iu shtuan tabelës kanonike `reservations`, `planned_start`, `planned_end` dhe `confirmed_at`. Rezervimet ekzistuese ruajnë UUID-të, aktorët, gjendjet dhe kohët e tyre. Intervalet e tyre mbeten NULL me kuptimin e rezervimit të menjëhershëm me fund të panjohur. Rezervimi temporal përdor `tstzrange(planned_start,planned_end,'[)')`. Kjo i lejon kufijtë ngjitur. Kufiri i ardhshëm i sipërm është momenti kur mbaron e drejta për të nisur. Përfundimi real shënohet me `released_at`. GiST ripërdor `btree_gist` nga P02.07 dhe mbulon bashkë spitalin, asetin dhe intervalin. [PostgreSQL 18 Range Types](https://www.postgresql.org/docs/18/rangetypes.html) · [PostgreSQL 18 btree_gist](https://www.postgresql.org/docs/18/btree-gist.html)

| Gjendja kanonike | Si evidentohet | Konflikti |
| --- | --- | --- |
| `IMMEDIATE_HELD` | Pa interval, pa nisje, pa lirim. | Përjashtimi e trajton si interval të pakufizuar. Konflikton me çdo rezervim të pazgjidhur të të njëjtit aset. |
| `PLANNED` | Interval i ardhshëm, ende pa kohë konfirmimi. | Bllokon mbivendosjen që nga planifikimi. |
| `CONFIRMED` | Interval dhe konfirmim, ende pa nisje. | Pranon kufij ngjitur. E drejta për të nisur vlen brenda intervalit dhe pas rivlerësimit. |
| `ACTIVE` | `started_at` ekziston dhe `released_at` mungon. | Indeksi unik fizik ndalon përdorim paralel. Planifikime të reja për këtë aset refuzohen deri te lirimi. |
| `OVERRUN` | Rezervim i nisur me orar të kaluar dhe pa lirim. | E mban indeksin fizik. Një rezervim i mëvonshëm ruan orarin dhe nuk aktivizohet derisa të lirohet përdorimi i parë. |
| `MISSED_PENDING` | Interval i kaluar pa nisje dhe pa dispozicion. | Vazhdon të jetë i gjurmueshëm. Menaxheri mund ta shënojë `MISSED` në mënyrë eksplicite. |
| `COMPLETED`, `CANCELLED`, `MISSED`, `RELEASED` | Kohë, aktor dhe arsye terminale. | Përjashtohen nga portat aktive. Historia ruhet. |

Rezervimet e menjëhershme të Transportit, Laboratorit, mirëmbajtjes së menjëhershme, inspektimit dhe operacioneve vazhdojnë përmes `equipment.acquire`. Portat e vjetra e kontrollojnë çdo rezervim të pazgjidhur. Kjo është zgjedhje konservatore derisa përdorimet e menjëhershme të kenë një kohë reale lirimi. Një orar i qetë për një pjesë të ditës nuk garanton që një përdorim pa afat do të lirohet para terminit tjetër. `active_reservation` gjen vetëm mbajtjen fizike dhe `outstanding_reservation` kontrollon edhe planifikimet e pazgjidhura. Ndryshimet e kujdestarisë, vendndodhjes dhe tërheqjes teknike respektojnë rezervimet.

### Mirëmbajtja e planifikuar

Menaxheri i autorizuar krijon një plan për kërkesën ekzistuese të mirëmbajtjes. Mund ta konfirmojë, anulojë ose ta shënojë të humbur pas skadimit kur është ende i panisur. I njëjti `start_maintenance` aktivizon rezervimin e konfirmuar në interval dhe ruan parakushtet ekzistuese të detyrës, stafit dhe kufizimit teknik. Pa plan aktiv, hyrja përdor rezervimin e menjëhershëm si më parë. Përfundimi dhe lirimi ruajnë verifikimin e pavarur të mirëmbajtjes.

## Orari dhe riplanifikimi

`schedule_exam` rezervon një aset, një dhomë dhe operatorin e caktuar, brenda të njëjtit transaksion. Dhomat dhe operatorët kanë përjashtime të veçanta GiST brenda radiologjisë. Përgjegjësia aktuale e dhomës dhe operatorit mbrohet nga indekset e ekzekutimit aktiv. Lista e pajisjeve është një projeksion për intervalin, ndërsa rezervimi kryen kontrollin autoritativ. Porta përdor aset me status aktiv, operim të lejuar, aftësi e kategori të aplikueshme, vendndodhje në dhomën e caktuar, provë inspektimi dhe rikthim në shërbim në gjeneratën aktuale.

P02.07 `time_input` kërkon timestamp ISO me `Z` ose offset që përputhet me zonën e spitalit. Një kohë lokale pa offset refuzohet. Ora që përsëritet në vjeshtë ndahet me offset të shprehur dhe boshllëku në pranverë refuzohet. Kohëzgjatja merret nga revizioni historik, ndërsa orari ruan instancat, zonën dhe versionin.

Riplanifikimi kërkon ID-në e orarit të mëparshëm dhe versionin e kërkesës. Mbyllja e orarit të vjetër, lirimi i rezervimit, rezervimi i ri dhe kushtet e dhomës e stafit bëhen në të njëjtin transaksion. Dështimi rikthen gjendjen e mëparshme. Orari dhe evidenca e vjetër ruhen. Riplanifikimi me udhëtim të pazgjidhur bllokohet. Anulimi i një orari të panisur ruan transportin si përgjegjësi të pavarur. Mbyllja e një intervali të nisur kërkon përfundimin eksplicit të ekzaminimit.

## Përgatitja, transporti dhe ekzaminimi

`preparation_evidence` shënon gjendjen e shprehur, kërkesën ekzakte, orarin, versionin, kohën dhe aktorin. Evidenca më e fundit e detyrueshme për çdo kërkesë duhet të jetë e plotë dhe brenda vlefshmërisë së konfiguruar. `clearances` ruan një vendim të veçantë të një profesionisti aktiv me specializimin e revizionit. Ky është një regjistër përgjegjësie njerëzore. Protokollet e përgatitjes, kriteret klinike dhe validimi i tyre mbeten në politikat e autorizuara të spitalit.

| Faza ose ngjarja | Parakushti dhe rezultati |
| --- | --- |
| Shqyrtuar dhe caktuar | Artikulli ka vendim pozitiv dhe operator që ka pranuar ofertën. |
| Orar i konfirmuar | Aseti, dhoma dhe operatori rezervohen në intervalin e saktë. |
| Arritja | Personeli i radiologjisë konfirmon pacientin dhe dhomën. Përdoret vendndodhja aktive e Care ose arritja në planin ekzakt të transportit të lidhur. Përgatitja mund të jetë ende e paplotë. |
| Nisja | Kërkon arritjen, praninë aktuale, dorëzimin nëse erdhi me transport, përgatitjen, autorizimin njerëzor, operatorin, pajisjen aktualisht të pranueshme dhe rezervimin brenda intervalit. |
| Përfundimi eksplicit | Mbyll ekzekutimin dhe liron rezervimin. Detyra mbetet e hapur për raportim dhe verifikim. |
| Kufizimi para nisjes | Projekton `REVIEW_REQUIRED`, bllokon nisjen dhe ruan historikun e orarit. Jep rrugë për anulim ose riplanifikim të autorizuar. |
| Kufizimi gjatë përdorimit | Regjistron `equipment.radiology.attention_required`, projekton `INTERRUPTION_REQUIRED` dhe lejon operatorin të regjistrojë `INTERRUPTED`. Rezervimi fizik mbahet. |
| Anulim i panisur | Rezervimi dhe orari dalin me arsye. Anulimi i artikullit dhe i transportit kanë vendime të veçanta. |

Transporti lidhet me kërkesë ekzistuese, pacient e episod identik, drejtim të deklaruar, plan efektiv dhe dhomë të njëjtë. Kthimi lidhet vetëm me udhëtimin e duhur të vajtjes. Mjeku ose infermieri i autorizuar në Care duhet të ketë edhe qasje te plani Transport. Ndryshimi i revizionit të transportit bllokon përdorimin e lidhjes së vjetër për arritje dhe nisje. Gjatë ekzaminimit aktiv ose të ndërprerë bllokohet nisja e transportit dhe lëvizja e zakonshme e vendndodhjes Care. Pas përfundimit të ekzaminimit, kthimi mund të vazhdojë ndërsa raporti pret verifikim. Alokimi i shtratit gjatë lëvizjes së përkohshme ruhet në Care.

Ndërprerja mban pacientin, pajisjen, dhomën dhe operatorin në gjendje të pazgjidhur. Mirëmbajtja e papajtueshme, mbyllja rutinë, regjistrimi i studimit dhe raportimi mbi ekzaminimin e ndërprerë bllokohen. Dispozicioni për rikuperim, ekzaminim jo të plotë dhe përsëritje kërkon një vendim të veçantë të autorizuar.

## Referenca dhe raporti

Referenca e studimit është vetëm metadata e mbrojtur e lidhur me ekzekutimin e përfunduar. Burimi, accession, aktori dhe koha ruhen. Një referencë lokale përdor accession lokal. Kontrata pranon identifikues të jashtëm të dhënë nga profesionist i autorizuar. Identifikuesi i jashtëm është unik brenda spitalit dhe burimit. UID-ja opsionale ka format të validuar dhe unicitet brenda spitalit. Nuk ruhet përmbajtje imazhi ose URL qasjeje. Provat përdorin vetëm referenca lokale sintetike.
Raporti ka identitet dhe numra versioni të pandryshueshëm. Versioni ka tekst të kufizuar, autor, kohë, ekzaminim dhe referencën e saktë të studimit kur kërkohet. `report_submissions`, `report_verifications` dhe `report_releases` ndajnë dorëzimin, vendimin profesional dhe publikimin. Verifikimi fillestar lidhet me identitetin ekzakt të verifikimit workflow, edhe kur operatori dhe autori janë të ndryshëm. Verifikuesi dhe publikuesi kanë specializimin aktiv dhe janë të ndryshëm nga autori. Publikuesi mund të jetë i njëjti profesionist që verifikoi. Miratimi arrihet për versionin e saktë.

Korrigjimi kërkon autorin e caktuar ende të autorizuar, publikimin ekzakt efektiv dhe arsyen. Ekziston një zinxhir korrigjimi me verifikim dhe publikim të ri. Versioni i kaluar dhe pranimi i tij ruhen. Versioni i ri paraqitet te Care kur bëhet efektiv. Shenjimi njerëzor i rëndësisë regjistron ngjarje të veçantë me ID-në e saktë të publikimit dhe versionit. Dërgimi i njoftimit dhe konfirmimi klinik mbeten evidenca të pavarura. Një pranim lidhet me aktorin dhe publikimin aktual.

Mbyllja administrative kërkon që çdo artikull të ketë publikim ose dispozicion të autorizuar dhe që të gjitha rezervimet të jenë zgjidhur. Pranimi klinik nuk është parakusht administrativ. Care mbron episodin me kërkesë të hapur. Guard-i radiologjik ruan edhe korrigjimet e pazgjidhura pas mbylljes administrative. Leximi klinik dhe mutacionet e raportit kërkojnë kujdes dhe episod aktiv. Pas mbylljes, evidenca vazhdon të jetë e lidhur me episodin origjinal dhe historiku departamental ruhet. Marrësi i autorizuar për raportet e vonuara dhe delegimi për korrigjim presin politikë të veçantë, e zbatueshme edhe për rezultatet e vonuara të laboratorit.

## ERD teknik

```mermaid
erDiagram
    CARE_PATIENTS ||--o{ CARE_ENCOUNTERS : "ka"
    CARE_ENCOUNTERS ||--o{ WORKFLOW_REQUESTS : "kontekst"
    WORKFLOW_REQUESTS ||--o| REQUESTS : "zgjeron"
    REQUESTS ||--|{ REQUEST_ITEMS : "permban"
    REQUEST_ITEMS ||--|| WORKFLOW_TASKS : "zbaton"
    EXAMINATION_TYPES ||--o{ EXAM_REVISIONS : "versionon"
    EXAM_REVISIONS ||--o{ REQUEST_ITEMS : "fikson"
    EXAM_REVISIONS ||--o{ PREPARATION_REQUIREMENTS : "kerkon"
    REQUEST_ITEMS ||--o{ SCHEDULES : "riplanifikon"
    EQUIPMENT_ASSETS ||--o{ EQUIPMENT_RESERVATIONS : "mbron"
    EQUIPMENT_RESERVATIONS ||--o| SCHEDULES : "mbulon"
    ORG_ROOMS ||--o{ SCHEDULES : "pret"
    CARE_STAFF ||--o{ SCHEDULES : "operon"
    SCHEDULES ||--o{ PREPARATION_EVIDENCE : "gjurmon"
    PREPARATION_REQUIREMENTS ||--o{ PREPARATION_EVIDENCE : "perputhet"
    SCHEDULES ||--o{ CLEARANCES : "autorizohet"
    SCHEDULES ||--o{ TRANSPORT_LINKS : "lidh"
    TRANSPORT_REQUESTS ||--o| TRANSPORT_LINKS : "ruan"
    SCHEDULES ||--o| ARRIVALS : "konfirmon"
    TRANSPORT_LINKS o|--o| ARRIVALS : "deshmon"
    SCHEDULES ||--o| EXECUTIONS : "aktivizon"
    REQUEST_ITEMS ||--o| EXECUTIONS : "ekzekuton"
    EXECUTIONS ||--o{ STUDY_REFERENCES : "referon"
    EXECUTIONS ||--o| REPORTS : "prodhon"
    REPORTS ||--o{ REPORT_VERSIONS : "versionon"
    STUDY_REFERENCES o|--o{ REPORT_VERSIONS : "deshmon"
    REPORT_VERSIONS ||--o| REPORT_SUBMISSIONS : "dorezohet"
    WORKFLOW_VERIFICATIONS o|--o| REPORT_SUBMISSIONS : "mbeshtet"
    REPORT_SUBMISSIONS ||--o| REPORT_VERIFICATIONS : "vendos"
    REPORT_VERIFICATIONS ||--o| REPORT_RELEASES : "lejon"
    REPORTS ||--o{ REPORT_RELEASES : "publikon"
    REPORT_RELEASES o|--o{ REPORT_VERSIONS : "paraardhes"
    REPORT_RELEASES ||--o{ ACKNOWLEDGMENTS : "pranohet"
```

Kardinaliteti i orareve për artikull pasqyron historikun. Indeksi i pjesshëm lejon vetëm një orar të pazgjidhur. Transporti lejon një lidhje për drejtim dhe orar. Publikimi efektiv është referencë e vetme në raport.

## Fjalori i të dhënave

Entitetet e mëposhtme janë në `hospitalflow_radiology`. FK-të përdorin `ON DELETE RESTRICT ON UPDATE RESTRICT`. Referencat pa namespace janë në radiologji. Funksionet, trigger-at dhe kufizimet që Prisma nuk hartëzon mbeten në migrimin autoritativ. [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql) · [Prisma](../../backend/prisma/schema.prisma)

### `examination_types`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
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

### `exam_revisions`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `type_id` | `uuid` | `NOT NULL` |
| `revision` | `integer` | `NOT NULL CHECK (revision>0)` |
| `label` | `varchar(120)` | `NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `modality` | `modality` | `NOT NULL` |
| `duration_seconds` | `integer` | `NOT NULL CHECK (duration_seconds BETWEEN 1 AND 86400)` |
| `equipment_category` | `hospitalflow_equipment.category_code` | `NOT NULL` |
| `equipment_capability` | `hospitalflow_equipment.capability_code` | `NOT NULL` |
| `clinical_specialization_id` | `uuid` | `NOT NULL` |
| `requires_study` | `boolean` | `NOT NULL` |
| `published_by_staff_id` | `uuid` | `NOT NULL` |
| `published_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,type_id,revision)`
- `UNIQUE (hospital_id,type_id,id)`
- FK `(hospital_id,type_id)` → `examination_types(hospital_id,id)`
- FK `(hospital_id,clinical_specialization_id)` → `hospitalflow_care.professional_specializations(hospital_id,id)`
- FK `(hospital_id,published_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `preparation_requirements`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `code` | `varchar(24)` | `NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$')` |
| `label` | `varchar(120)` | `NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]')` |
| `required` | `boolean` | `NOT NULL` |
| `validity_minutes` | `integer` | `CHECK (validity_minutes BETWEEN 1 AND 10080)` |

- `UNIQUE (hospital_id,exam_revision_id,id)`
- `UNIQUE (hospital_id,exam_revision_id,code)`
- FK `(hospital_id,exam_revision_id)` → `exam_revisions(hospital_id,id)`

### `requests`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `patient_id` | `uuid` | `NOT NULL` |
| `encounter_id` | `uuid` | `NOT NULL` |
| `source_department_id` | `uuid` | `NOT NULL` |
| `department_id` | `uuid` | `NOT NULL` |
| `ordered_by_staff_id` | `uuid` | `NOT NULL` |
| `ordered_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `version` | `integer` | `NOT NULL DEFAULT 0 CHECK (version>=0)` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,id,department_id)`
- `UNIQUE (hospital_id,id,patient_id,encounter_id)`
- FK `(hospital_id,patient_id,encounter_id,id)` → `hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id)`
- FK `(hospital_id,source_department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- FK `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)`
- FK `(hospital_id,ordered_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `request_items`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `request_id` | `uuid` | `NOT NULL` |
| `department_id` | `uuid` | `NOT NULL` |
| `type_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `task_id` | `uuid` | `NOT NULL UNIQUE` |
| `reviewed_by_staff_id` | `uuid` | `NULL` |
| `reviewed_at` | `timestamptz(3)` | `NULL` |
| `disposition` | `item_disposition` | `NULL` |
| `disposition_reason` | `item_reason` | `NULL` |
| `disposition_by_staff_id` | `uuid` | `NULL` |
| `disposed_at` | `timestamptz(3)` | `NULL` |
| `reporter_staff_id` | `uuid` | `NULL` |
| `reporter_assigned_by_id` | `uuid` | `NULL` |
| `reporter_assigned_at` | `timestamptz(3)` | `NULL` |
| `created_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,request_id,type_id)`
- `UNIQUE (hospital_id,request_id,id,exam_revision_id)`
- FK `(hospital_id,request_id,department_id)` → `requests(hospital_id,id,department_id)`
- FK `(hospital_id,department_id,type_id)` → `examination_types(hospital_id,department_id,id)`
- FK `(hospital_id,type_id,exam_revision_id)` → `exam_revisions(hospital_id,type_id,id)`
- FK `(hospital_id,request_id,task_id)` → `hospitalflow_workflow.tasks(hospital_id,request_id,id)`
- FK `(hospital_id,reviewed_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,disposition_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,reporter_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,reporter_assigned_by_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((reviewed_by_staff_id IS NULL)=(reviewed_at IS NULL))`
- `CHECK (num_nonnulls(disposition,disposition_reason,disposition_by_staff_id,disposed_at) IN (0,4))`
- `CHECK (num_nonnulls(reporter_staff_id,reporter_assigned_by_id,reporter_assigned_at) IN (0,3))`
- `CHECK (disposition IS DISTINCT FROM 'REJECTED' OR reviewed_at IS NOT NULL)`

### `schedules`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `request_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `revision` | `integer` | `NOT NULL CHECK (revision>0)` |
| `asset_id` | `uuid` | `NOT NULL` |
| `reservation_id` | `uuid` | `NOT NULL UNIQUE` |
| `room_id` | `uuid` | `NOT NULL` |
| `operator_staff_id` | `uuid` | `NOT NULL` |
| `generation` | `integer` | `NOT NULL CHECK (generation>=0)` |
| `category_version` | `integer` | `NOT NULL CHECK (category_version>=0)` |
| `starts_at` | `timestamptz(3)` | `NOT NULL` |
| `ends_at` | `timestamptz(3)` | `NOT NULL` |
| `time_zone` | `varchar(64)` | `NOT NULL` |
| `scheduled_by_staff_id` | `uuid` | `NOT NULL` |
| `scheduled_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `ended_by_staff_id` | `uuid` | `NULL` |
| `ended_at` | `timestamptz(3)` | `NULL` |
| `end_reason` | `schedule_end` | `NULL` |

- `UNIQUE (hospital_id,request_id,id)`
- `UNIQUE (hospital_id,item_id,revision)`
- `UNIQUE (hospital_id,id,exam_revision_id)`
- `UNIQUE (hospital_id,request_id,item_id,id,room_id,operator_staff_id)`
- FK `(hospital_id,request_id,item_id,exam_revision_id)` → `request_items(hospital_id,request_id,id,exam_revision_id)`
- FK `(hospital_id,asset_id,request_id,reservation_id)` → `hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,id)`
- FK `(hospital_id,room_id)` → `hospitalflow_org.rooms(hospital_id,id)`
- FK `(hospital_id,operator_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,scheduled_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- FK `(hospital_id,ended_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (isfinite(starts_at) AND isfinite(ends_at) AND starts_at<ends_at)`
- `CHECK (num_nonnulls(ended_by_staff_id,ended_at,end_reason) IN (0,3))`
- `CHECK (ended_at IS NULL OR ended_at>=scheduled_at)`
- `CONSTRAINT radiology_schedule_room_no_overlap EXCLUDE USING gist ( hospital_id hospitalflow_extensions.gist_uuid_ops WITH =, room_id hospitalflow_extensions.gist_uuid_ops WITH =, tstzrange(starts_at,ends_at,'[)') WITH && ) WHERE (ended_at IS NULL)`
- `CONSTRAINT radiology_schedule_staff_no_overlap EXCLUDE USING gist ( hospital_id hospitalflow_extensions.gist_uuid_ops WITH =, operator_staff_id hospitalflow_extensions.gist_uuid_ops WITH =, tstzrange(starts_at,ends_at,'[)') WITH && ) WHERE (ended_at IS NULL)`

### `preparation_evidence`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `schedule_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `requirement_id` | `uuid` | `NOT NULL` |
| `request_version` | `integer` | `NOT NULL CHECK (request_version>=0)` |
| `ready` | `boolean` | `NOT NULL` |
| `recorded_by_staff_id` | `uuid` | `NOT NULL` |
| `recorded_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,schedule_id,requirement_id,request_version)`
- FK `(hospital_id,schedule_id,exam_revision_id)` → `schedules(hospital_id,id,exam_revision_id)`
- FK `(hospital_id,exam_revision_id,requirement_id)` → `preparation_requirements(hospital_id,exam_revision_id,id)`
- FK `(hospital_id,recorded_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `clearances`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `schedule_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `request_version` | `integer` | `NOT NULL CHECK (request_version>=0)` |
| `approved` | `boolean` | `NOT NULL` |
| `recorded_by_staff_id` | `uuid` | `NOT NULL` |
| `recorded_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,schedule_id,request_version)`
- FK `(hospital_id,schedule_id,exam_revision_id)` → `schedules(hospital_id,id,exam_revision_id)`
- FK `(hospital_id,recorded_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `transport_links`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `request_id` | `uuid` | `NOT NULL` |
| `schedule_id` | `uuid` | `NOT NULL` |
| `patient_id` | `uuid` | `NOT NULL` |
| `encounter_id` | `uuid` | `NOT NULL` |
| `transport_request_id` | `uuid` | `NOT NULL UNIQUE` |
| `transport_revision` | `integer` | `NOT NULL CHECK (transport_revision>0)` |
| `leg` | `transport_leg` | `NOT NULL` |
| `linked_by_staff_id` | `uuid` | `NOT NULL` |
| `linked_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,schedule_id,id)`
- `UNIQUE (hospital_id,schedule_id,leg)`
- FK `(hospital_id,request_id,schedule_id)` → `schedules(hospital_id,request_id,id)`
- FK `(hospital_id,request_id,patient_id,encounter_id)` → `requests(hospital_id,id,patient_id,encounter_id)`
- FK `(hospital_id,patient_id,encounter_id,transport_request_id)` → `hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id)`
- FK `(hospital_id,transport_request_id,transport_revision)` → `hospitalflow_transport.plans(hospital_id,request_id,revision)`
- FK `(hospital_id,linked_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `arrivals`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `schedule_id` | `uuid` | `NOT NULL` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `transport_link_id` | `uuid` | `NULL` |
| `received_by_staff_id` | `uuid` | `NOT NULL` |
| `arrived_at` | `timestamptz(3)` | `NOT NULL` |

- `UNIQUE (hospital_id,schedule_id)`
- FK `(hospital_id,schedule_id,exam_revision_id)` → `schedules(hospital_id,id,exam_revision_id)`
- FK `(hospital_id,schedule_id,transport_link_id)` → `transport_links(hospital_id,schedule_id,id)`
- FK `(hospital_id,received_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (isfinite(arrived_at))`

### `executions`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `request_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL UNIQUE` |
| `schedule_id` | `uuid` | `NOT NULL UNIQUE` |
| `room_id` | `uuid` | `NOT NULL` |
| `operator_staff_id` | `uuid` | `NOT NULL` |
| `state` | `execution_state` | `NOT NULL DEFAULT 'RUNNING'` |
| `started_at` | `timestamptz(3)` | `NOT NULL` |
| `ended_at` | `timestamptz(3)` | `NULL` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,item_id,id)`
- FK `(hospital_id,request_id,item_id,schedule_id,room_id,operator_staff_id)` → `schedules(hospital_id,request_id,item_id,id,room_id,operator_staff_id)`
- `CHECK ((state='RUNNING')=(ended_at IS NULL))`
- `CHECK (ended_at IS NULL OR ended_at>=started_at)`

### `study_references`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `execution_id` | `uuid` | `NOT NULL` |
| `source_system` | `varchar(32)` | `NOT NULL CHECK (source_system COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$')` |
| `accession` | `varchar(48)` | `NOT NULL CHECK (accession COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$')` |
| `external_id` | `varchar(80)` | `CHECK (external_id COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$')` |
| `study_uid` | `varchar(64)` | `CHECK (study_uid COLLATE "C" ~ '^(0\|[1-9][0-9]*)(\.(0\|[1-9][0-9]*))+$')` |
| `registered_by_staff_id` | `uuid` | `NOT NULL` |
| `registered_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,execution_id,id)`
- `UNIQUE (hospital_id,source_system,accession)`
- `UNIQUE (hospital_id,source_system,external_id)`
- `UNIQUE (hospital_id,study_uid)`
- FK `(hospital_id,execution_id)` → `executions(hospital_id,id)`
- FK `(hospital_id,registered_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((source_system='LOCAL')=(external_id IS NULL))`
- `CHECK (source_system<>'LOCAL' OR study_uid IS NULL)`

### `reports`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `request_id` | `uuid` | `NOT NULL` |
| `item_id` | `uuid` | `NOT NULL UNIQUE` |
| `execution_id` | `uuid` | `NOT NULL UNIQUE` |
| `exam_revision_id` | `uuid` | `NOT NULL` |
| `latest_number` | `integer` | `NOT NULL DEFAULT 0 CHECK (latest_number>=0)` |
| `effective_number` | `integer` | `CHECK (effective_number BETWEEN 1 AND latest_number)` |
| `created_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,id,execution_id)`
- FK `(hospital_id,request_id,item_id,exam_revision_id)` → `request_items(hospital_id,request_id,id,exam_revision_id)`
- FK `(hospital_id,item_id,execution_id)` → `executions(hospital_id,item_id,id)`
- FK `(hospital_id,id,effective_number)` → `report_releases(hospital_id,report_id,number)` (`radiology_effective_release_fk`)

### `report_versions`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `report_id` | `uuid` | `NOT NULL` |
| `execution_id` | `uuid` | `NOT NULL` |
| `study_reference_id` | `uuid` | `NULL` |
| `number` | `integer` | `NOT NULL CHECK (number>0)` |
| `replaces_number` | `integer` | `NULL` |
| `correction_reason` | `correction_reason` | `NULL` |
| `narrative` | `varchar(8000)` | `NOT NULL CHECK (narrative ~ '[^[:space:]]' AND translate(narrative,chr(10)\|\|chr(13)\|\|chr(9),'') !~ '[[:cntrl:]]')` |
| `recorded_by_staff_id` | `uuid` | `NOT NULL` |
| `recorded_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,report_id,number)`
- `UNIQUE (hospital_id,report_id,number,id)`
- FK `(hospital_id,report_id,execution_id)` → `reports(hospital_id,id,execution_id)`
- FK `(hospital_id,execution_id,study_reference_id)` → `study_references(hospital_id,execution_id,id)`
- FK `(hospital_id,recorded_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((replaces_number IS NULL)=(correction_reason IS NULL))`
- `CHECK (replaces_number IS NULL OR replaces_number<number)`
- FK `(hospital_id,report_id,replaces_number)` → `report_releases(hospital_id,report_id,number)` (`radiology_correction_previous_release_fk`)

### `report_submissions`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `version_id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `task_id` | `uuid` | `NULL` |
| `workflow_verification_id` | `uuid` | `UNIQUE` |
| `submitted_by_staff_id` | `uuid` | `NOT NULL` |
| `submitted_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,version_id)`
- FK `(hospital_id,version_id)` → `report_versions(hospital_id,id)`
- FK `(hospital_id,task_id,workflow_verification_id)` → `hospitalflow_workflow.task_verifications(hospital_id,task_id,id)`
- FK `(hospital_id,submitted_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK ((task_id IS NULL)=(workflow_verification_id IS NULL))`

### `report_verifications`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `version_id` | `uuid` | `PRIMARY KEY` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `approved` | `boolean` | `NOT NULL` |
| `rejection_reason` | `verification_rejection` | `NULL` |
| `verified_by_staff_id` | `uuid` | `NOT NULL` |
| `verified_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,version_id,approved)`
- FK `(hospital_id,version_id)` → `report_submissions(hospital_id,version_id)`
- FK `(hospital_id,verified_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`
- `CHECK (approved=(rejection_reason IS NULL))`

### `report_releases`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `report_id` | `uuid` | `NOT NULL` |
| `version_id` | `uuid` | `NOT NULL UNIQUE` |
| `number` | `integer` | `NOT NULL CHECK (number>0)` |
| `approved` | `boolean` | `NOT NULL DEFAULT true CHECK (approved)` |
| `important` | `boolean` | `NOT NULL` |
| `released_by_staff_id` | `uuid` | `NOT NULL` |
| `released_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,id)`
- `UNIQUE (hospital_id,report_id,number)`
- FK `(hospital_id,report_id,number,version_id)` → `report_versions(hospital_id,report_id,number,id)`
- FK `(hospital_id,version_id,approved)` → `report_verifications(hospital_id,version_id,approved)`
- FK `(hospital_id,released_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

### `acknowledgments`

| Kolona | Tipi PostgreSQL | Kufizimet ose vlera fillestare |
| --- | --- | --- |
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `hospital_id` | `uuid` | `NOT NULL` |
| `release_id` | `uuid` | `NOT NULL` |
| `acknowledged_by_staff_id` | `uuid` | `NOT NULL` |
| `acknowledged_at` | `timestamptz(3)` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

- `UNIQUE (hospital_id,release_id,acknowledged_by_staff_id)`
- FK `(hospital_id,release_id)` → `report_releases(hospital_id,id)`
- FK `(hospital_id,acknowledged_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)`

## Ndryshimet kanonike, tipat dhe indekset

| Kolona në `hospitalflow_equipment.reservations` | Tipi | Rregulli |
| --- | --- | --- |
| `planned_start`, `planned_end` | `timestamptz(3)` nullable | Të dyja NULL për rezervimin e menjëhershëm. Për interval janë të fundme dhe fillimi i paraprin fundit. |
| `confirmed_at` | `timestamptz(3)` nullable | Plotësohet një herë për planin. Nisja me interval kërkon konfirmimin paraprak. |
| `purpose` dhe `end_reason` | Enum-et ekzistuese | Shtohen `RADIOLOGY` dhe `MISSED`. `MISSED` lidhet vetëm me interval të kaluar pa nisje. |

| Tipi i radiologjisë | Vlerat |
| --- | --- |
| `modality` | `XRAY`, `CT`, `MRI`, `ULTRASOUND`, `MAMMOGRAPHY`, `OTHER` |
| `item_disposition` | `REJECTED`, `CANCELLED` |
| `item_reason` | `ORDERING_REVIEW`, `CONTEXT_UNRESOLVED`, `RESOURCE_UNAVAILABLE`, `DUPLICATE_REQUEST` |
| `schedule_end` | `RESCHEDULED`, `CANCELLED`, `MISSED`, `COMPLETED` |
| `transport_leg` | `OUTBOUND`, `RETURN` |
| `execution_state` | `RUNNING`, `COMPLETED`, `INTERRUPTED` |
| `correction_reason` | `DOCUMENTATION_CORRECTION`, `CONTENT_CORRECTION`, `VERIFIER_REQUEST` |
| `verification_rejection` | `CONTENT_REVIEW`, `EVIDENCE_REVIEW`, `DOCUMENTATION_REVIEW` |

| Indeksi ose përjashtimi | Fusha dhe qëllimi |
| --- | --- |
| `equipment_reservation_no_overlap` | GiST, spital/aset/`tstzrange` për rezervime të pazgjidhura. Intervali i menjëhershëm është i pakufizuar. |
| `equipment_one_active_reservation` | Unik i pjesshëm, spital/aset për mbajtjen e menjëhershme ose rezervimin e nisur dhe të paliruar. |
| `equipment_one_planned_maintenance` | Unik i pjesshëm, një plan i pazgjidhur për kërkesë mirëmbajtjeje. |
| `radiology_schedule_room_no_overlap` | GiST, spital/dhomë/interval për orare të pazgjidhura. |
| `radiology_schedule_staff_no_overlap` | GiST, spital/operator/interval për orare të pazgjidhura. |
| `radiology_current_schedule` | Një orar i pazgjidhur për artikull. |
| `radiology_room_active`, `radiology_staff_active` | Një ekzekutim aktiv ose i ndërprerë për dhomë dhe operator. |
| `radiology_requests_encounter_idx` | Kërkimi sipas spitalit dhe episodit. |

Çelësat primarë dhe kufizimet `UNIQUE` në fjalor krijojnë mbrojtjet e tyre. FK-të kompozite mbajnë tenant-in bashkë me pacientin, episodin, artikullin, orarin, rezervimin dhe publikimin. Trigger-i i orarit verifikon që rezervimi kanonik i konfirmuar ka intervalin ekzakt. Trigger-at ruajnë historikun e ndryshimeve, bllokojnë fshirjen dhe TRUNCATE dhe kushtëzojnë gjendjet terminale të workflow-t me evidencat radiologjike. Prisma diff dhe kontrolli i katalogut PostgreSQL përdoren së bashku për këto veçori.

## Autorizimi, RLS dhe kufiri PostgreSQL

Të gjitha mutacionet kërkojnë identitet të verifikuar, profil dhe anëtarësi aktive, spital aktiv dhe staf aktiv. Kontrolli kontekstual zbaton rolin efektiv dhe lejen e operacionit. Nuk shtohet rol i ri. Inventari arrin **170 tabela domeni, 23 role, 256 leje dhe 581 lidhje rol–leje**.

| Roli ekzistues | Lejet e reja |
| --- | --- |
| `HOSPITAL_ADMIN` | `radiology.catalog.read`, `radiology.catalog.manage`, `equipment.maintenance.schedule` |
| `DEPARTMENT_ADMIN` | `radiology.catalog.read`, `radiology.catalog.manage`, `equipment.maintenance.schedule` |
| `DOCTOR` | `radiology.catalog.read`, `radiology.request.read`, `radiology.preparation.record`, `radiology.transport.coordinate`, `radiology.report.read.released`, `radiology.report.acknowledge`, `radiology.history.read`, `radiology.request.create`, `radiology.request.cancel` |
| `NURSE` | `radiology.catalog.read`, `radiology.request.read`, `radiology.preparation.record`, `radiology.transport.coordinate`, `radiology.report.read.released`, `radiology.report.acknowledge`, `radiology.history.read` |
| `HEAD_NURSE` | `radiology.catalog.read`, `radiology.request.read`, `radiology.preparation.record`, `radiology.transport.coordinate`, `radiology.report.read.released`, `radiology.report.acknowledge`, `radiology.history.read` |
| `RADIOLOGY_STAFF` | `radiology.catalog.read`, `radiology.request.read`, `radiology.request.review`, `radiology.request.complete`, `radiology.schedule.create`, `radiology.schedule.reschedule`, `radiology.equipment.reserve`, `radiology.preparation.record`, `radiology.arrival.confirm`, `radiology.examination.assign`, `radiology.examination.accept`, `radiology.examination.execute`, `radiology.examination.complete`, `radiology.examination.authorize`, `radiology.study.register`, `radiology.report.assign`, `radiology.report.record`, `radiology.report.verify`, `radiology.report.release`, `radiology.report.correct`, `radiology.history.read` |

| Konteksti | Kushti që zbatohet |
| --- | --- |
| Katalog dhe plan mirëmbajtjeje | Administratori i spitalit ose departamentit të zbatueshëm. Lexuesit e katalogut shohin metadata dhe kërkesat e deklaruara për revizionin. |
| Porosi dhe anulim artikulli | `DOCTOR` në departamentin burimor dhe ekipin aktiv Care. |
| Rishikim, orar, mbërritje, caktim dhe mbyllje | `RADIOLOGY_STAFF` i caktuar në departamentin e ekzaminimit me lejen për veprimin. |
| Përgatitje | Care aktiv në departamentin burimor ose staf i autorizuar i radiologjisë në destinacion. |
| Lidhje transporti | Care aktiv me autorizim për kërkesën Transport dhe planin ekzakt. |
| Nisje, përfundim dhe ndërprerje | Operatori që pranoi caktimin, me lejen aktuale dhe rezervimin përkatës. |
| Autorizim njerëzor, autor i raportit, verifikim, publikim dhe korrigjim | Departament i njëjtë dhe specializim aktual i revizionit. Autorësia kërkon caktim. Verifikimi dhe publikimi kërkojnë profesionist tjetër nga autori. |
| Leximi i raportit | Care aktiv me leje lexon publikimet. Autori i caktuar lexon draftet e veta. Verifikuesi i kualifikuar lexon versionet e dorëzuara. |
| Konfirmim klinik | Profesionist aktiv i ekipit Care, publikim efektiv dhe identitet i saktë i publikimit. |
| Historiku | Care në kontekst aktual ose stafi i autorizuar i radiologjisë në departament. Metadata e auditit nuk përmban raportin. |

| Objekti | Kontrolli |
| --- | --- |
| Të 18 tabelat radiologjike | RLS aktive me politikë restriktive `radiology_runtime_deny`, `USING(false) WITH CHECK(false)`. Runtime nuk ka grante direkte. |
| Rezervimi kanonik | RLS dhe pronësia ekzistuese, kontrolli temporal në SQL, pa DML direkt për runtime. Projeksioni i ri i pajisjeve jep fazat dhe kohët pa identitet pacienti. |
| Workflow gjenerik | Kërkesat dhe detyrat e radiologjisë përjashtohen nga leximi gjenerik. Funksionet gjenerike refuzojnë mutacionet. |
| Klinika | Projeksionet e autorizuara verifikojnë Care ose departamentin/rolin e ekzaminimit. Për kohët e ekspozuara përdoret `appointments.utc_text` që normalizon UTC për klientët. |

| Roli PostgreSQL | Privilegji |
| --- | --- |
| Roli ekzistues i migrimeve | Pronar i objekteve dhe funksioneve. Testet e migrimit përdorin rol pa superuser dhe pa BYPASSRLS. |
| `hospitalflow_runtime` | USAGE në skemën dhe enum-et e nënshkrimeve. EXECUTE në **36 hyrje radiologjike** dhe tre hyrje të reja të mirëmbajtjes/projeksionit kanonik. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Privilegjet e radiologjisë revokohen. |
| Ndihmësit dhe trigger-at | Ekzekutim privat. Hyrjet `SECURITY DEFINER` fiksojnë `search_path = pg_catalog, pg_temp` dhe kualifikojnë objektet. |

## Transaksioni dhe auditimi

Rrjedha radiologjike kyç episodin dhe stabilizon pacientin, kyç prindin workflow, kërkesën radiologjike dhe pastaj rreshtat e lidhur. Leximet fillestare të identitetit të artikullit, orarit dhe versionit gjejnë prindin. Lidhja e transportit stabilizon planin përmes kërkesës ekzistuese nën të njëjtin episod. Kur rezervimi ndryshon, asetet merren sipas UUID në rend, pastaj kyçet transaksionalë të dhomës dhe operatorit në rend të qëndrueshëm, pastaj rezervimi dhe rreshti rezultues. Përjashtimet dhe indekset i zbatojnë rregullat edhe në databazë. Mirëmbajtja ruan rendin e saj aset–kërkesë pune, me kërkesë workflow të vetën. Kufizimi i pajisjes punon nën kyçin kanonik dhe nuk kërkon prindin radiologjik.

Nisja e ekzaminimit dhe regjistrimi i një korrigjimi përditësojnë rreshtin e episodit për t'i detyruar transaksionet me snapshot të vjetër të riprovojnë. `40001` kërkon rilexim të versionit. `23P01` raporton konflikt të intervalit ose pajisje me përgjegjësi aktive. `23505` mbulon konfliktin e menjëhershëm, dublikatat dhe çelësat me ngarkesë tjetër. Konflikti kthen të gjithë shkrimin. Operacionet nuk bëjnë cikle të pakufizuara riprovimi.

Idempotenca ekzistuese lidhet me spitalin, aktorin, operacionin dhe UUID të dërguar nga klienti. Pas rishikimit të autorizimit, ngarkesa identike kthen identitetin e ruajtur. Përmbajtja klinike përpunon vetëm hash për këtë kontroll. Kërkesa, evidenca, rezervimi, auditi, outbox-i dhe çelësi konfirmohen ose zhbëhen së bashku.

Auditi i katalogut përdor `radiology.catalog.*` me burim lokal. Familjet `radiology.request.*`, `radiology.schedule.*`, `radiology.preparation.*`, `radiology.transport.*`, `radiology.examination.*`, `radiology.study.*` dhe `radiology.report.*` mbajnë porosinë, aktorin, burimin, kohën dhe faktet e kufizuara. `equipment.reservation.planned`, `confirmed`, `activated` dhe `released` dokumentojnë evolucionin kanonik. `equipment.radiology.attention_required` lidhet me rezervimin dhe kufizimin. Outbox-i përdor version skeme 1, ID të ngjarjes dhe referencat minimale `requestId`, `resourceId`, si dhe `versionId` për publikim ose rëndësi. Raporti, të dhënat e pacientit dhe identifikuesi i jashtëm i studimit mbeten jashtë ngarkesës. `published_at IS NULL` tregon pritjen.

## Kontratat ndërmjet domeneve

Kontratat përdorin kufirin e spitalit dhe, kur ka pacient, identitetin e njëjtë të pacientit dhe episodit. Një dështim autorizimi përfundon pa shkrim. Një shkëputje e planit ose kontekstit kërkon dispozicion të shprehur.

| Domeni dhe statusi | Nga dhe te | Autoriteti, minimizimi dhe rezervimi | Transaksioni, ngjarja dhe sjellja në dështim |
| --- | --- | --- | --- |
| Pacientë dhe personel, **implementuar** | Care → kërkesa, caktimi dhe evidenca | Pacient dhe episod aktiv, rol dhe departament i vlefshëm. Vetëm çelësa relacionale të nevojshëm. | Episodi para workflow-t. Kërkesa regjistrohet në audit pas autorizimit. Çelësi i kërkesës deduplikon. Mbyllja ose lëvizja me përgjegjësi aktive refuzohet. |
| Mjek–infermier, **pjesor** | Care team → përgatitje, raport i publikuar dhe pranim | Personel aktiv me lejen e kontekstit. Vlerësimi klinik dhe shtrati mbeten në domenin e tyre. | Episodi para kërkesës. `radiology.report.acknowledged` për publikimin efektiv. Ndjekja klinike kërkon vendim të veçantë. |
| Vizitat, **pjesor** | `appointments.time_input` dhe zonat → orari radiologjik | I njëjti format UTC dhe kuptim `[)`. Orari i konsultave dhe turnet e tjera mbeten te Vizitat. | Koha interpretohet para marrjes së rezervimit. Konflikti rikthen tërë riplanifikimin. Koordinimi global i kalendarëve të stafit mbetet i shtyrë. |
| Transporti, **implementuar në DB** | Kërkesa dhe revizioni Transport → lidhja e orarit | Pacient, episod, plan, dhomë dhe drejtim i verifikuar. Shtrati i përkohshëm ruhet. Asnjë tekst raporti për transportuesin. | Kyç i episodit, prindërit e tyre dhe çelësat e planit. `radiology.transport.linked`, vetëm një lidhje për drejtim. Plani i vjetruar pengon nisjen. Rrjedhat vijojnë veçmas. |
| Pastrimi dhe higjiena, **pjesor** | Evidencë e konfiguruar e destinacionit Transport → parakusht i nisjes | Vetëm destinacioni dhe statusi i evidencës. Klinikët vazhdojnë të vendosin përgatitjen. | Para aktivizimit të asetit, kërkesat me transport kontrollojnë dëshminë aktuale me kontratën e Transportit. Evidenca e paplotë e ndalon nisjen dhe transaksioni zhbëhet. |
| Pajisjet dhe mirëmbajtja, **implementuar** | Aset, kategori, vendndodhje dhe rezervim → orar dhe ekzekutim | Një aset kanonik dhe një portë konflikti. Pa identifikim pacientësh në projeksionet teknike. | Asetet kyçen në rend. Planifikimi, konfirmimi dhe lirimi kanë ngjarje kanonike dhe çelësa të transaksionit. Kufizimi ruan përgjegjësinë aktive. |
| Laboratori, **implementuar për rezervimin** | `processing_runs` dhe orari → `equipment.reservations` | Aftësi e konfiguruar dhe provë e njëjtë teknike. Rezervimi i menjëhershëm bllokon planin temporal kur fundi mbetet i panjohur. | Një shkrues fiton në portën e asetit. `23505` ose `23P01` sipas hyrjes. Politika e përbashkët për rezultate të vonuara mbetet e shtyrë. |
| Emergjenca, **shtyrë** | Rasti dhe dorëzimi → porosi radiologjike e autorizuar | Identiteti te Care dhe departamenti pritës duhen verifikuar. Kërkesa mund të përdorë përparësinë operative. | Kontrata e ardhshme duhet të deduplikojë rast–porosi dhe të respektojë rendin e episodit, workflow dhe asetit. Transferimi i emergjencës mbetet i pavarur. |
| Shared Workflow, **implementuar** | Kërkesë, artikull, detyrë, caktim dhe verifikim natyror | Kategoria e menaxhuar dhe lejet kontekstuale. Draftet nuk ekspozohen përmes workflow-t. | Rishikimi, caktimi, aktivizimi dhe publikimi mbeten atomikë. Bypass gjenerik refuzohet. |
| Audit dhe njoftime, **pjesor** | Publikimi dhe shenjimi i rëndësisë → audit/outbox | Spital, burim, version dhe ngarkesë minimale. Marrësi kërkon qasje të verifikuar. | Outbox në commit të njëjtë. Botuesi i ardhshëm deduplikon me ID të ngjarjes dhe mban përpjekjet e dështimit. Pranimi dhe dorëzimi janë veprime të ndara. |

## Gjurmueshmëria RD-01–RD-13

Për çdo rresht, baza jep kontratën SQL të autorizuar dhe testin e mëposhtëm. Rrjedhat kërkojnë më vonë API të dedikuar NestJS dhe UI mobile me identitet e validim. Asnjë rresht nuk varet nga RIS ose PACS për ekzekutimin aktual. [Provat e integrimit](../../backend/test/database/radiology.db-spec.ts)

| RD | Entiteti, operacioni dhe leja kontekstuale | Kriteri dhe prova | Varësia e ardhshme |
| --- | --- | --- | --- |
| RD-01 | `examination_types`, `exam_revisions`, `read_catalog`, `read_requirements` | Katalog aktiv dhe revizion historik. Testohen konfigurimi, leja dhe çaktivizimi. | Katalog klinik i miratuar dhe hartëzim terminologjik. |
| RD-02 | `requests`, `request_items`, `create_request`, mjeku në Care | Spital, pacient, episod, përparësi, çelës ose konflikt dhe shumë artikuj. | Porosi e hyrë nga UI ose referencë e jashtme. |
| RD-03 | `review_item`, caktimi workflow dhe `assign_reporter` | Vendimet mbeten të veçanta dhe refuzimi mban arsye. | Radha e punës dhe delegimi i autorizuar. |
| RD-04 | `schedules`, `schedule_exam`, `reschedule_exam` nga radiologjia | UTC, DST, intervale ngjitur dhe rollback i të gjitha burimeve. | Koordinim global i orareve dhe kapaciteteve. |
| RD-05 | `equipment.reservations`, aftësia, konfirmimi dhe aktivizimi | Një portë, konfliktet me Transport, Lab e Maintenance, zënia pas skadimit. | Përdorime të tjera kohore sipas miratimit. |
| RD-06 | `transport_links`, `link_transport` nga Care | Plan ekzakt, pacient i njëjtë, vajtje dhe kthim të veçantë. Bed occupancy ruhet. | Përzgjedhje dhe ekran i koordinimit. |
| RD-07 | `arrivals`, `confirm_arrival` nga radiologjia pritëse | Pacient, episod dhe dhomë e saktë. Arritja regjistrohet para plotësimit të përgatitjes. | Verifikim fizik i identitetit. |
| RD-08 | `preparation_evidence`, `clearances`, `executions`, `start_exam` | Evidencë, vendim njerëzor, dorëzim, operator aktiv dhe rezervim i vlefshëm. | Protokolle klinike, pajisje dhe validim në terren. |
| RD-09 | `end_exam`, `schedules` dhe rezervimi | Përfundim eksplicit ose ndërprerje. Fundi automatik i orarit nuk liron përdorimin. | Dispozicion përjashtimor dhe përsëritje me justifikim. |
| RD-10 | `study_references`, `reports`, `record_report` dhe `submit_report` | Referencë e ekzaminimit të saktë, autor i caktuar dhe version historik. | Studim dhe përmbajtje nga RIS/PACS. |
| RD-11 | `report_verifications`, `report_releases`, `verify_report` e `release_report` | Ndarje e autorit, verifikim i ekzaktë dhe vetëm një publikim efektiv. | Licencim, botim i autorizuar dhe dërgim. |
| RD-12 | `report_versions`, `correct_report`, publikimi dhe konfirmimi | Lidhje me publikimin efektiv, vendim i ri dhe pranim i veçantë. | Delegimi dhe rakordimi klinik. |
| RD-13 | Projeksionet e autorizuara të orareve, transportit, rezultateve dhe auditit | Gjurmueshmëri, RLS, kufi spitali dhe faqe historiku. | Arkiva, retention dhe ndërfaqe mobile. |

## Kontrata e ardhshme RIS, PACS dhe DICOM

Një integrim i ardhshëm duhet të lidhë `source_system`, ID-në e porosisë së jashtme dhe accession-in me kërkesën dhe artikullin lokal. Study Instance UID dhe Series Instance UID duhen marrë vetëm nga burimi i autorizuar dhe duhen vërtetuar në kontekst. Raporti i jashtëm lidhet me identitetin lokal dhe versionin. Burimi dhe identifikuesi i mesazhit formojnë çelësin e deduplikimit brenda spitalit. I njëjti mesazh dhe hash mund të kthejnë lidhjen ekzistuese. Përmbajtja konfliktuale, pacienti i pasigurt ose rendi i gabuar duhen vendosur në shqyrtim të autorizuar, me gabim të gjurmueshëm dhe pa publikim automatik.

| Standardi ose shërbimi | Hipoteza e hartëzimit |
| --- | --- |
| FHIR `ServiceRequest` | Kërkesa dhe artikulli, identifikuesi, aktori dhe konteksti i pacientit. [HL7 ServiceRequest R4](https://hl7.org/fhir/R4/servicerequest.html) |
| FHIR `ImagingStudy` | Metadata e studimit, identitetet e serisë dhe referencat e lidhura. [HL7 ImagingStudy R4](https://hl7.org/fhir/R4/imagingstudy.html) |
| FHIR `DiagnosticReport` | Publikimi, versioni i saktë dhe lidhja me porosinë/studimin. [HL7 DiagnosticReport R4](https://hl7.org/fhir/R4/diagnosticreport.html) |
| DICOM, DICOMweb, RIS dhe PACS | Hartëzim në kufi të dedikuar, shërbim i autentikuar dhe qasje e verifikuar për çdo studim. Qasja dhe kërkimi duhet të auditohen. [DICOM PS3.18](https://dicom.nema.org/medical/dicom/current/output/html/part18.html) |

Kërkohen kontratë e versionuar, politikë e pacientit dhe spitalit, autorizim i marrjes së sigurt, ruajtje dhe provë e ndërveprimit. Integrimet dhe imazhet reale mbeten të shtyra.

## Regjistri i kërkesave të mbetura

| Statusi | Kërkesat |
| --- | --- |
| **Implementuar** | Orari dhe rezervimi kanonik kohor, evidenca e përgatitjes, lidhja me transport, arritja, ekzekutimi, referencat, versionet e raportit dhe auditimi në databazë. |
| **Pjesor** | Autoriteti profesional mbështetet te roli dhe specializimi lokal. Verifikimi i kredencialeve dhe licencimit është i shtyrë. Ngjarjet e rëndësisë janë në outbox. Shërbimi i botimit, marrësi i verifikuar dhe dëshmia e dërgimit janë të shtyra. |
| **Bllokuar me gjendje të kontrolluar** | Ekzaminimi i ndërprerë dhe pajisja mbeten të zëna deri në dispozicion të autorizuar. Raporti dhe rezultati laboratorik pas mbylljes së episodit presin politikën e përgjegjësisë së marrësit. |
| **Shtyrë** | Katalogu spitalor, protokollet e përgatitjes, validimi i përshtatshmërisë klinike dhe identiteti fizik i pacientit. Procedurat e prodhuesit dhe certifikimi i pajisjeve kërkojnë validim të veçantë. |
| **Shtyrë** | RIS, PACS, DICOM dhe DICOMweb, ruajtja dhe marrja e imazhit, qasja në imazhe dhe politika e afatit të ruajtjes. |
| **Shtyrë** | Rikuperimi përjashtimor, ekzaminimi jo i plotë dhe përsëritja, planifikimi i stafit ndërmjet domeneve, kapaciteti me shumë pajisje, delegimi i korrigjimit, publikimi te pacienti, ndërfaqet mobile dhe njoftimet reale. |
| **Paprovuar** | Operimi fizik dhe klinik, persona realë, imazhe reale, pajisjet reale dhe certifikimi profesional ose rregullator. |

Regjistri plotëson detyrat ekzistuese të hapura dhe ruan dokumentet historike.

## Paketa vijuese

P02.10.06 — Pharmacy Coordination kërkon autorizim të veçantë. Varësitë e vlefshme janë Care dhe ekipi aktiv, IAM dhe lejet kontekstuale, workflow me detyra e ndarje të përgjegjësisë, outbox dhe idempotenca. Evidencat e radiologjisë dhe laboratorit mund të lidhen vetëm nëpërmjet publikimeve të autorizuara kur kjo kërkohet. Porositë, verifikimi dhe dispozicioni i farmacisë kërkojnë kontratën e tyre, me politika të autorizuara dhe prova tenant-i.


## Matrica e përputhshmërisë për të njëjtin aset

Çdo qelizë vlen pasi janë verifikuar leja, tenant-i, gjendja teknike dhe konteksti i kërkesës. Intervalet në asete të ndryshme mund të mbivendosen, përveç kufizimit të dhomës ose operatorit.

| Rezervimi ekzistues | Operacion i ri i menjëhershëm | Plan i ri i ardhshëm | Aktivizim i rezervimit përkatës |
| --- | --- | --- | --- |
| Asnjë ose vetëm histori e liruar | Lejohet sipas gjendjes. | Lejohet sipas intervalit. | Kërkon rresht ekzakt të konfirmuar. |
| Mbajtje e menjëhershme e paliruar | Refuzohet. | Refuzohet për çdo interval. | Refuzohet sa kohë aseti është i zënë. |
| Plan ose konfirmim i panisur | Refuzohet deri në dispozicion. | Lejohen intervalet e ndara dhe ngjitur. Mbivendosja refuzohet. | Vetëm konfirmimi ekzakt brenda intervalit. |
| Përdorim aktiv i programuar, brenda ose pas intervalit | Refuzohet. | Plan i ri refuzohet deri në lirim. | Një konfirmim tjetër nuk aktivizohet derisa të lirohet përdorimi fizik. |
| Interval i humbur, ende pa dispozicion | Refuzohet deri në dispozicion. | Intervalet e ardhshme të ndara mund të planifikohen. | Refuzohet pas skadimit. |
| Ekzaminim i ndërprerë | Refuzohet. | Refuzohet. | Kërkon zgjidhjen e përgjegjësisë ekzistuese. |

| Tranzicioni i raportit | Evidenca e kërkuar |
| --- | --- |
| Ekzekutim i përfunduar → draft | Autori i caktuar dhe referenca e zbatueshme. |
| Draft → dorëzim | Versioni ekzakt i fundit dhe autor i verifikuar. |
| Dorëzim → miratim ose refuzim | Vendim i një profesionisti tjetër me specializimin aktiv. Refuzimi ruan arsyen. |
| Miratim → publikim | Vendim pozitiv i versionit ekzakt dhe publikues i autorizuar. |
| Publikim efektiv → draft korrigjimi | Referencë te publikimi i saktë, autor ende aktiv dhe arsye e shprehur. Cikli i dorëzimit, verifikimit dhe publikimit përsëritet. |
| Publikim efektiv → konfirmim klinik | Profesionist i autorizuar në ekipin aktiv Care dhe dëshmi unike për aktorin e publikimin. |


## Regjistri i validimit më 2 dhjetor 2026

Mjedisi i izoluar përdori PostgreSQL **18.0**, Node **24.22.1**, npm **11.19.1** dhe Prisma CLI, Client dhe Adapter PG **7.10.1**. Kaluan **364 prova**. **332** i përkasin bazës paraprake dhe **32** i përkasin radiologjisë dhe portës kohore. Regjistri PostgreSQL kaloi **339 prova** në **14 skedarë**.

| Komanda ose grupi i provave | Kodi i daljes | Evidenca |
| --- | --- | --- |
| `npm.cmd run build` | 0 | NestJS build dhe gjenerimi i klientit. |
| `npm.cmd test` | 0 | 20 prova unit në 3 skedarë. |
| `npm.cmd run test:e2e` | 0 | 5 prova E2E. |
| `npm.cmd run lint` | 0 | Backend pa gjetje në ekzekutimin final. |
| `node node_modules/typescript/bin/tsc --noEmit` në `backend` dhe `mobile` | 0 dhe 0 | Të dyja kontrollet e tipeve kaluan. |
| `node node_modules/prisma/build/index.js validate` | 0 | Skema është e vlefshme. |
| `npm run prisma:generate` nga build dhe test | 0 | Klienti përfshin modelet e radiologjisë dhe kolonat kohore. |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>` | 0 | 307 integrime ekzistuese dhe 32 prova të radiologjisë ose portës kohore. |
| `prisma migrate deploy` fillestar, inkremental dhe i përsëritur | 0 | 14 migrime në loopback. Kalimi nga P02.10.04 ruajti identitetet dhe rezervimet aktive e historike. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Skema e vendosur nga zero përputhet me Prisma. |
| Katalogu PostgreSQL dhe RLS | 0 në suitën DB | Tri përjashtime kohore të paketuara, RLS në 18 tabela, grante të ngushta dhe refuzim edhe me grante të përkohshme të tabelës. |
| Konkurenca dhe kompatibiliteti | 0 në suitën DB | Radiologji–Transport, Radiologji–Laborator, Radiologji–Mirëmbajtje, intervale ngjitur, zënie pas fundit dhe një aktivizim ose anulim. |
| Raportet dhe autorizimi | 0 në suitën DB | Versionim, verifikim ekzakt, një publikim, korrigjim dhe pranim i veçantë, izolim ndërmjet spitaleve dhe rollback atomik. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-fund` | 0 dhe 0 | Runtime i paketuar ngarkoi klientin dhe Adapter PG. Në loopback `/health` dha 200 dhe `/health/ready` dha 503 me DB sintetike qëllimisht të padisponueshme. |
| `npm.cmd audit --json` | 0 | 0 gjetje, nga 0 në raportin e P02.10.04. |
| `npm.cmd audit --omit=dev --json` | 0 | 0 gjetje, nga 0 në raportin e P02.10.04. |
| `git diff --check` dhe `git status --short --branch` | 0 dhe 0 | Dega `feature/hospitalflow-one-architecture`. Ndryshimet ekzistuese dhe të kësaj pakete janë lokale. Git dha njoftime për konvertimin LF/CRLF. |

Regjistri PostgreSQL zgjati **302,59 s** në kohë muri. Trupat e 339 provave zunë **99,47 s** si shumë. Përgatitja e fixture-s radiologjike zgjati **53,27 s**, përfshirë **1,62 s** për migrimin inkremental. Trupat e 32 provave të reja zunë **43,33 s**, dhe skedari zgjati **98,83 s** me përgatitjen e mbylljen e fixture-s. Këto janë kohë të provave sintetike.

Ekzekutimi i parë i izoluar i radiologjisë dha **29 kalime dhe 2 dështime**. Kolonat ruanin instancën e saktë, ndërsa projeksionet SQL të tipit `timestamptz` përmes Prisma u shfaqën me zhvendosje lokale njëorëshe. Daljet përdorin tani `hospitalflow_appointments.utc_text`. E njëjta provë krahason orarin me ISO UTC. U shtua një provë `REPEATABLE READ` për garën mes nisjes dhe një lëvizjeje të Care me snapshot të vjetër. Auditët npm fillestarë dështuan te qasja në regjistër. Të dyja kaluan me qasje të autorizuar.

## Migrimet dhe skedarët

Të **13 SHA-256** paraprake u krahasuan me raportet P02.10.03/P02.10.04 dhe me historikun e vendosjes inkrementale. Vlera SHA-256 e migrimit të 14-të është `9bf75cd5ec5ce403bb0d77a1b78aabee0bf900bc9c48841847273c675977c54f`. [P02.10.03](equipment-and-maintenance.md#historiku-dhe-sha-256) · [P02.10.04](laboratory-coordination.md#migrimet-dhe-skedarët)

| Ndryshimi | Skedarët |
| --- | --- |
| Të rinj | [Migrimi SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql), [radiology.db-spec.ts](../../backend/test/database/radiology.db-spec.ts) dhe ky dokument. |
| Prisma dhe fixture | [schema.prisma](../../backend/prisma/schema.prisma), [postgres-fixture.ts](../../backend/test/database/postgres-fixture.ts). |
| Provat ekzistuese | Lista e migrimeve ose inventari në `hospital`, `care`, `workflow`, `coordination`, `appointment`, `ambulance`, `cleaning`, `emergency`, `transport`, `equipment` dhe `laboratory` me prapashtesën `.db-spec.ts`. Prova historike e laboratorit krahason kolonat e vjetra të rezervimit. Prova radiologjike verifikon veçmas vlerat NULL të kolonave të reja për rreshtat e trashëguar. |
| Dokumentacioni | [AGENTS.md](../../AGENTS.md), [overview.md](overview.md), [Equipment and Maintenance](equipment-and-maintenance.md#zgjerimi-p021005--intervalet-e-përbashkëta) dhe [README i migrimeve](../../backend/prisma/migrations/README.md). |

Validimi përdori vetëm loopback dhe të dhëna sintetike. MVP-ja e pastrimit, `public.kerkesat_pastrimit`, Supabase dhe skemat e menaxhuara të autentikimit mbetën jashtë migrimit. Varësitë ruajtën manifestin dhe lockfile-in paraprak. Puna e dukshme më herët në `git status` u ruajt.
