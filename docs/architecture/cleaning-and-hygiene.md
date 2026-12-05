# P02.10.01 — Cleaning and Hygiene

Migrimi i dhjetë shton `hospitalflow_cleaning` me 13 tabela. Kërkesa, detyra, caktimi, verifikimi, eskalimi, auditi, outbox-i dhe idempotenca vazhdojnë të administrohen nga `hospitalflow_workflow`. `hospitalflow_org` zotëron dhomat dhe departamentet. `hospitalflow_care` zotëron pacientët, episodet dhe okupimin. [Migrimi SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql) · [Skema Prisma](../../backend/prisma/schema.prisma)

`HARTA.md` dhe `MODELI.md` dokumentojnë krijimin dhe leximin e kërkesave të dhomës në MVP. Skenarët në `BISEDAT.md` janë të simuluar. Katalogu CL-01–CL-12 vjen nga kërkesa për P02.10.01. Burimet lokale nuk përcaktojnë procedura të miratuara të higjienës, raporte stafi ose kushte fizike për cilësinë e pastrimit. [Harta e MVP-së](../../HARTA.md) · [Skema lokale legacy](../../supabase/01-tabela.sql) · [Kontrata e migrimit të ardhshëm](cleaning-compatibility.md)

## Kërkesat dhe vendndodhja

`HYGIENE_CLEANING` është kategoria operative teknike për rrjedhën e normalizuar. `CLEANING` e P02.05 vazhdon t'u shërbejë thirrësve ekzistues. Kërkesa e re krijon një detyrë të detyrueshme `CLEANING_WORK` dhe një `request_details` që lidh detyrën me kategorinë, vendndodhjen dhe revizionin e checklistës. Tabela e detajeve ka FK për shtrirjen spital–kërkesë–detyrë dhe për kombinimin e spitalit, vendndodhjes, departamentit e dhomës. Një trigger kontrollon edhe përputhjen me dhomën dhe departamentin e kërkesës e të detyrës.

Administratori regjistron zona `ROOM`, `BATHROOM` ose `COMMON_AREA` të ankoruara në një dhomë reale të Org. `BATHROOM` mund të përfaqësojë nënzonën e një dhome. Për hapësirë të përbashkët kërkohet regjistrim i hapësirës në Org. Paketa mbështet një pikë pastrimi për lloj dhe dhomë. Dhoma, kati, ndërtesa, departamenti dhe reparti përkatës duhet të jenë aktivë. Hartëzimi ruan departamentin përgjegjës. Ndryshimi i topologjisë e bllokon ekzekutimin e ri kur përputhja humbet. Historiku ruhet.

| Kodi | Vendndodhja e konfiguruar | Përdorimi |
|---|---|---|
| `ROOM_CLEANING` | `ROOM` | Pacient, kujdes infermieror në episodin aktiv, personel operativ ose orar |
| `BATHROOM_CLEANING` | `BATHROOM` | Personel i autorizuar ose orar |
| `COMMON_AREA_CLEANING` | `COMMON_AREA` | Personel i autorizuar ose orar |
| `LINEN_REPLACEMENT` | `ROOM` | Personel i autorizuar ose orar |
| `WASTE_COLLECTION` | Një lloj zone i zgjedhur nga spitali | Personel i autorizuar ose orar |

Kodet dhe emrat konfigurohen për çdo spital. Kategoria mund të çaktivizohet për punë të re dhe të riaktivizohet me version të freskët. Punët ekzistuese ruajnë lidhjet. Një kategori kërkon checklist të publikuar dhe verifikim të pavarur në këtë paketë. Dezinfektimi i autorizuar mbetet në pritje të specifikimit të spitalit.

- **Pacienti** përdor `create_request(...,'PATIENT',encounter,...)` me anëtarësi `PATIENT`, lidhje aktive të llogarisë, pacient të verifikuar, episod aktiv dhe vendndodhje aktuale që përputhet me dhomën e zgjedhur.
- **Kërkesa e asistuar** përdor `ASSISTED` nga infermieri ose kryeinfermieri i departamentit dhe ekipit të kujdesit për episodin e saktë. Dëshmia e kontekstit lidhet me vendosjen aktive të pacientit.
- **Kërkesa operative** përdor `OPERATIONAL` nga personeli i autorizuar i departamentit. Fushat klinike të workflow-t janë bosh për të tre burimet. Vetëm `request_details.encounter_location_id` ruan lidhjen e mbrojtur kur ka kontekst kujdesi. Pamjet operative kthejnë dhomën, kategorinë, prioritetin, caktimin dhe statusin. Ato nuk japin emër, diagnozë, identitet pacienti, ID episodi ose ID të llogarisë së nismëtarit.

## Cikli i detyrës dhe checklistës

| Operacioni SQL | Tranzicioni dhe kushti |
|---|---|
| `create_request` ose `generate_scheduled` | Kërkesa `OPEN`, detyra `PENDING`, prioritet `NORMAL`, revizion i publikuar i fiksuar |
| `assign_task` | `PENDING → ASSIGNED`, ofertë për një pastrues aktiv në departament. Ricaktimi nga `ASSIGNED`, `ACCEPTED` ose `IN_PROGRESS` revokon caktimin e kaluar dhe ruan historikun |
| `respond_assignment` | `ASSIGNED → ACCEPTED` vetëm nga personi i caktuar. Refuzimi mbyll ofertën dhe kthen detyrën në `PENDING` |
| `start_task` | `ACCEPTED → IN_PROGRESS`. Hap përpjekje për caktimin aktual dhe revizionin e përcaktuar në kërkesë |
| `record_check` | `IN_PROGRESS`, vetëm për përpjekjen aktuale të padërguar. Një rezultat për pikë dhe përpjekje. Aktori dhe koha dalin nga konteksti i verifikuar |
| `submit_completion` | `IN_PROGRESS → PENDING_VERIFICATION` vetëm kur çdo pikë e detyrueshme ka rezultat. Lidh përpjekjen me verifikimin ekzistues të workflow-t |
| `verify_completion(approve=true)` | `PENDING_VERIFICATION → VERIFIED` vetëm kur të gjitha pikat e detyrueshme kanë `PASS`. Mbikëqyrësi duhet të jetë person tjetër nga dorëzuesi |
| `verify_completion(approve=false)` | Vendimi `REJECTED` dhe arsye e strukturuar. Detyra kthehet në `IN_PROGRESS` dhe hapet përpjekje korrigjuese që referon refuzimin dhe kërkon dëshmi të re për të gjitha pikat e detyrueshme |
| `finish_request(cancel_request=false)` | Mbikëqyrësi mbyll caktimin, detyrën `VERIFIED → COMPLETED` dhe kërkesën `OPEN → COMPLETED` atomikisht. Dëshmia e verifikimit dhe mungesa e eskalimit të hapur mbeten kushte |
| `finish_request(cancel_request=true)` | Detyra dhe kërkesa kalojnë në `CANCELLED` nga gjendje joterminale dhe pasi zgjidhen eskalimet. Caktimi revokohet, verifikimi në pritje shënohet `VOIDED` dhe provat ruhen |
| `set_priority`, `escalate_task`, `resolve_escalation` | Prioriteti ndryshohet nga mbikëqyrësi në kërkesë dhe detyrë. Eskalimi ruan të njëjtën detyrë, departament dhe arsye. Një eskalim aktiv për detyrë |

Checklistat konfigurohen nga administratori. Një kategori ka një shabllon dhe disa revizione të publikuara. `publish_checklist` pranon 1–64 pika të renditura dhe kërkon të paktën një pikë të detyrueshme. Kodi dhe pozicioni janë unikë brenda revizionit. Publikimi shton një revizion të pandryshueshëm me të gjitha pikat në një transaksion. Një checklist i publikuar nuk rishkruan asnjë detyrë të hapur ose të përfunduar.

Rezultatet janë `PASS`, `FAILED` dhe `NOT_APPLICABLE` vetëm për pikë opsionale. Një rezultat `FAILED` në pikë të detyrueshme lejon dorëzimin për vendim të dokumentuar dhe bllokon aprovimin. Në refuzim, përpjekja e re ruan të njëjtin revizion dhe lidhjen e saktë me provën e refuzuar. Përpjekjet e reja pas ricaktimit fillojnë pa rezultatet e pastruesit të mëparshëm. Gjendjet terminale mbeten të mbyllura.

## Oraret dhe përgatitja fizike

`save_schedule` ruan konfigurim ditor ose javor me ditë ISO 1–7, orë lokale dhe interval përfshirës datash. Çdo ndryshim shton revizion me kopje të zonës së spitalit. Ndryshimi i kategorisë ose vendndodhjes kërkon orar të ri, duke ruajtur kuptimin historik të ID-së. `generate_scheduled` krijon një kërkesë për datë lokale të vlefshme dhe të arritur, nga revizioni aktiv dhe me checklistën e publikuar në çastin e gjenerimit. Çelësi unik spital–orar–datë lokale ruan një gjenerim edhe pas ndryshimit të revizionit. Dy orare të konfiguruara veçmas mbeten kontrata të pavarura.

Ora lokale joekzistuese gjatë kalimit veror refuzohet. Për orën e përsëritur përdoret interpretimi standard i PostgreSQL për zonën e ruajtur. Testet e Berlinit verifikojnë boshllëkun dhe çastin e dytë në vjeshtë. Gjenerimin e thërret mbikëqyrësi i autorizuar. Aplikacioni i ardhshëm mund ta orkestrojë në mënyrë të kontrolluar. [PostgreSQL 18 për konvertimin e zonës](https://www.postgresql.org/docs/18/functions-datetime.html#FUNCTIONS-DATETIME-ZONECONVERT)

Verifikimi shënon provën e detyrës. Okupimi dhe historia e shtretërve vazhdojnë në Care, rezervimi i dhomës dhe gatishmëria e ekipit në Emergency, ndërsa inspektimi dhe rikuperimi i automjetit në Ambulance. Gjendja operative e pastërtisë së gjithë dhomës dhe përdorimi i provës në këto procese kërkojnë kontrata të tjera. [Kontratat ndërmjet moduleve](cleaning-compatibility.md#kontratat-e-ardhshme-ndërmjet-moduleve)

## IAM, RLS dhe autorizimi kontekstual

Tabela liston lejet e shtuara me prefiksin `cleaning.`. Katalogu merr 20 leje dhe 29 lidhje, duke ripërdorur 23 rolet ekzistuese.

| Roli | Lejet e reja | Konteksti |
|---|---|---|
| `HOSPITAL_ADMIN` | `location.manage`, `category.manage`, `checklist.manage` | Staf aktiv në spital. Konfigurimi lokal |
| `CLEANING_SUPERVISOR` | `request.create.operational`, `request.read.self`, `task.read.department`, `task.assign`, `task.verify`, `priority.manage`, `task.escalate`, `task.escalation.resolve`, `schedule.manage`, `audit.read` | Departament aktiv. Vendimi i verifikimit kërkon person tjetër nga dorëzuesi |
| `CLEANER` | `request.create.operational`, `request.read.self`, `task.read.assigned`, `task.accept`, `task.execute`, `checklist.record`, `task.completion.submit`, `task.escalate` | Departament aktiv dhe caktim i vlefshëm për operacionet e detyrës |
| `NURSE`, `HEAD_NURSE` | `request.create.assisted`, `request.create.operational`, `request.read.self` | Departament aktiv. Për asistim nevojitet anëtarësia e ekipit të kujdesit në episodin e saktë |
| `PATIENT` | `request.create.self`, `request.read.self` | Llogari e lidhur me pacientin e verifikuar, autorizim për dhomën aktuale kur krijohet kërkesa |

Funksionet e normalizuara përdorin `DatabaseService.transactionAs` me identitet të verifikuar. Kontrolli i IAM-it kërkon spital, profil, anëtarësi dhe rol aktiv. Funksionet e stafit kërkojnë staf aktiv dhe caktim organizativ sipas detyrës. Vetëcaktimi dhe vetëverifikimi refuzohen. Anëtarësia terapeutike vlerësohet nga Care. Për kërkesat e normalizuara, lejet e vjetra të workflow-t nuk mjaftojnë për leximin e rreshtave ose për mutacionet gjenerike. Funksionet publike ekzistuese delegojnë te të njëjtat implementime për kategoritë ekzistuese. Hyrjet e brendshme që kalojnë drejtpërdrejt te motori përjashtohen nga grantet e rolit runtime.

| Roli i databazës | Skema dhe funksionet | RLS dhe privilegjet |
|---|---|---|
| Pronari i migrimeve | Zotëron objektet. Funksionet e përcaktuara me `SECURITY DEFINER` përdorin pronësinë dhe kontrollojnë kontekstin | Trigger-at mbrojnë identitetin dhe historikun. Detyrat kontrollojnë provën para ndryshimit të statusit |
| `hospitalflow_runtime` | `USAGE` në skemë dhe tipe dhe `EXECUTE` vetëm në 23 hyrjet e listuara | Pa grante direkte mbi tabelat e modulit. RLS me `cleaning_runtime_deny`, `USING (false)` dhe `WITH CHECK (false)` në 13 tabelat |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Pa qasje në objektet e pastrimit | Pa grante tabelash |

## Transaksionet, versionet dhe provat

Komandat e punës kyçin identitetin e autorizuar dhe kërkesën prind përpara ndryshimit të detyrës. Ripërdorimi i kyçjes së workflow-t serializon caktimin, ndryshimet e checklistës, dorëzimin, verifikimin dhe anulimin për të njëjtën kërkesë. Kodi përdor kyçje mbi anëtarësitë, role dhe caktimet aktive kur autorizimi varet prej tyre. Publikimi kyç shabllonin. Oraret kyçin rreshtin e orarit, ndërsa indeksi unik mbron datën lokale. Caktimi mbetet ekskluziv për detyrë. Rregullat globale të ngarkesës së personelit dhe renditja e punëve fizike në të njëjtën dhomë mbeten përgjegjësi operacionale. [PostgreSQL 18 për kyçjet](https://www.postgresql.org/docs/18/explicit-locking.html)

`workflow.claim` dhe `retain_result` mbrojnë riprovimin me spital, subjekt, operacion dhe hash të parametrave. Konteksti rivlerësohet përpara kthimit të rezultatit. Versioni i vjetruar jep `40001`, dublikati i papajtueshëm `23505`, parakushti i paplotësuar `23514` dhe autorizimi i pamjaftueshëm `42501`. Aplikacioni i ardhshëm mund të rilexojë versionin dhe të riprovojë me kufij. Operacionet e planifikuara përdorin të njëjtin mekanizëm dhe unikalitetin e datës së punës.

Ngjarjet e workflow-t mbulojnë caktimin, pranimin, fillimin, dorëzimin, verifikimin dhe mbylljen. Ngjarjet `cleaning.*` mbulojnë konfigurimin, krijimin, evidencën e pikës, ripunimin dhe gjenerimin. Ngjarjet e konfigurimit përdorin `cleaning.config.*` me spital dhe burim. Outbox-i v1 përdor `resourceId` dhe `requestId` kur ka kërkesë. Shtesat e auditit përfshijnë vetëm metadata operacionale si rezultati, arsyeja ose revizioni. Ruajtja e biznesit, auditit, outbox-it dhe idempotencës është atomike. Ngjarjet presin publikuesin e ardhshëm.


## Modeli relacional dhe fjalori i të dhënave

```mermaid
erDiagram
    HOSPITALS ||--o{ CATEGORIES : zotëron
    ROOMS ||--o{ LOCATIONS : ankoron
    DEPARTMENTS ||--o{ LOCATIONS : mbulon
    CATEGORIES ||--o| CHECKLIST_TEMPLATES : konfiguron
    CHECKLIST_TEMPLATES ||--o{ CHECKLIST_REVISIONS : versionon
    CHECKLIST_REVISIONS ||--|{ CHECKLIST_ITEMS : përcakton
    SERVICE_REQUESTS ||--o| REQUEST_DETAILS : zgjerohet
    TASKS ||--o| REQUEST_DETAILS : cakton
    LOCATIONS ||--o{ REQUEST_DETAILS : synon
    ENCOUNTER_LOCATIONS o|--o{ REQUEST_DETAILS : provon
    CHECKLIST_REVISIONS ||--o{ REQUEST_DETAILS : fikson
    REQUEST_DETAILS ||--o{ EXECUTION_ATTEMPTS : përmban
    TASK_ASSIGNMENTS ||--o{ EXECUTION_ATTEMPTS : autorizon
    EXECUTION_ATTEMPTS ||--o{ ITEM_RESULTS : dokumenton
    CHECKLIST_ITEMS ||--o{ ITEM_RESULTS : mat
    EXECUTION_ATTEMPTS ||--o| SUBMISSIONS : dorëzon
    TASK_VERIFICATIONS ||--o| SUBMISSIONS : shqyrton
    SUBMISSIONS ||--o| VERIFICATION_REJECTIONS : arsyeton
    TASK_VERIFICATIONS o|--o| EXECUTION_ATTEMPTS : korrigjohet
    CATEGORIES ||--o{ SCHEDULES : planifikon
    LOCATIONS ||--o{ SCHEDULES : synon
    SCHEDULES ||--|{ SCHEDULE_REVISIONS : versionon
    SCHEDULE_REVISIONS ||--o{ SCHEDULE_OCCURRENCES : gjeneron
    REQUEST_DETAILS ||--o| SCHEDULE_OCCURRENCES : rezulton
```

Pjesët SQL më poshtë japin fushat, tipat, çelësat dhe kufizimet e plota për tabelat e reja. FK-të përdorin `ON DELETE RESTRICT` dhe `ON UPDATE RESTRICT`. Kjo mbron historinë edhe kur kategorizimi ose orari ndryshon.

### `locations`

Zona e pastrimit me ankorë fizike dhe departament të Org.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
room_id uuid NOT NULL,
department_id uuid NOT NULL,
kind hospitalflow_cleaning.location_kind NOT NULL,
code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,id),
UNIQUE (hospital_id,id,department_id,room_id),
UNIQUE (hospital_id,code),
UNIQUE (hospital_id,room_id,kind),
FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `categories`

Katalog lokal dhe gjendja për krijim të punëve të reja.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
code hospitalflow_cleaning.category_code NOT NULL,
name varchar(120) NOT NULL CHECK (name<>'' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
location_kind hospitalflow_cleaning.location_kind NOT NULL,
active boolean NOT NULL DEFAULT true,
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
UNIQUE (hospital_id,id),
UNIQUE (hospital_id,code),
CHECK (code='WASTE_COLLECTION'
OR (code IN ('ROOM_CLEANING','LINEN_REPLACEMENT') AND location_kind='ROOM')
OR (code='BATHROOM_CLEANING' AND location_kind='BATHROOM')
OR (code='COMMON_AREA_CLEANING' AND location_kind='COMMON_AREA'))
```

### `checklist_templates`

Shablloni i vetëm i kategorisë dhe numri i revizionit më të fundit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
category_id uuid NOT NULL,
code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
name varchar(120) NOT NULL CHECK (name<>'' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,category_id),
UNIQUE (hospital_id,category_id,id),
FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_cleaning.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `checklist_revisions`

Publikimi atomik me revizion dhe autor aktiv.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
category_id uuid NOT NULL,
template_id uuid NOT NULL,
revision integer NOT NULL CHECK (revision>0),
published_by_staff_id uuid NOT NULL,
published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,id),
UNIQUE (hospital_id,category_id,id),
UNIQUE (hospital_id,category_id,template_id,revision),
FOREIGN KEY (hospital_id,category_id,template_id) REFERENCES hospitalflow_cleaning.checklist_templates(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `checklist_items`

Pikat e një revizioni, nga 1 deri në 64.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
revision_id uuid NOT NULL,
code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
label varchar(160) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
position integer NOT NULL CHECK (position BETWEEN 1 AND 64),
mandatory boolean NOT NULL,
UNIQUE (hospital_id,revision_id,id),
UNIQUE (hospital_id,revision_id,code),
UNIQUE (hospital_id,revision_id,position),
FOREIGN KEY (hospital_id,revision_id) REFERENCES hospitalflow_cleaning.checklist_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `request_details`

Zgjerimi i kërkesës dhe lidhja e detyrës me kontekstin e fiksuar.

```sql
request_id uuid PRIMARY KEY,
hospital_id uuid NOT NULL,
task_id uuid NOT NULL UNIQUE,
category_id uuid NOT NULL,
location_id uuid NOT NULL,
department_id uuid NOT NULL,
room_id uuid NOT NULL,
revision_id uuid NOT NULL,
source hospitalflow_cleaning.request_source NOT NULL,
encounter_location_id uuid,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,request_id),
UNIQUE (hospital_id,task_id,revision_id),
FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,category_id,revision_id) REFERENCES hospitalflow_cleaning.checklist_revisions(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,location_id,department_id,room_id) REFERENCES hospitalflow_cleaning.locations(hospital_id,id,department_id,room_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,room_id,encounter_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,room_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
CHECK ((source IN ('PATIENT','ASSISTED'))=(encounter_location_id IS NOT NULL))
```

### `execution_attempts`

Përpjekje historike nën caktimin përkatës, me lidhje opsionale me refuzimin.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
task_id uuid NOT NULL,
revision_id uuid NOT NULL,
assignment_id uuid NOT NULL,
staff_id uuid NOT NULL,
attempt_number integer NOT NULL CHECK (attempt_number>0),
corrects_verification_id uuid UNIQUE,
opened_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,task_id,id),
UNIQUE (hospital_id,id,revision_id,staff_id),
UNIQUE (hospital_id,task_id,attempt_number),
FOREIGN KEY (hospital_id,task_id,revision_id) REFERENCES hospitalflow_cleaning.request_details(hospital_id,task_id,revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,task_id,assignment_id,staff_id) REFERENCES hospitalflow_workflow.task_assignments(hospital_id,task_id,id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,task_id,corrects_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `item_results`

Rezultat i vetëm i atribuuar për pikën e përpjekjes.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
attempt_id uuid NOT NULL,
revision_id uuid NOT NULL,
item_id uuid NOT NULL,
staff_id uuid NOT NULL,
outcome hospitalflow_cleaning.check_outcome NOT NULL,
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,attempt_id,item_id),
FOREIGN KEY (hospital_id,attempt_id,revision_id,staff_id) REFERENCES hospitalflow_cleaning.execution_attempts(hospital_id,id,revision_id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,revision_id,item_id) REFERENCES hospitalflow_cleaning.checklist_items(hospital_id,revision_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `submissions`

Lidhje një më një me përpjekjen dhe verifikimin e workflow-t.

```sql
verification_id uuid PRIMARY KEY,
hospital_id uuid NOT NULL,
task_id uuid NOT NULL,
attempt_id uuid NOT NULL UNIQUE,
submitted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,task_id,verification_id),
FOREIGN KEY (hospital_id,task_id,attempt_id) REFERENCES hospitalflow_cleaning.execution_attempts(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,task_id,verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `verification_rejections`

Arsye e strukturuar për refuzimin.

```sql
verification_id uuid PRIMARY KEY,
hospital_id uuid NOT NULL,
task_id uuid NOT NULL,
reason hospitalflow_cleaning.rejection_reason NOT NULL,
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (hospital_id,task_id,verification_id) REFERENCES hospitalflow_cleaning.submissions(hospital_id,task_id,verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `schedules`

Identiteti i qëndrueshëm i orarit dhe versioni aktual.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
location_id uuid NOT NULL,
category_id uuid NOT NULL,
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,id),
FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_cleaning.locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_cleaning.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `schedule_revisions`

Konfigurimi historik ditor ose javor, me zonën e spitalit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
schedule_id uuid NOT NULL,
revision integer NOT NULL CHECK (revision>0),
active boolean NOT NULL,
effective_from date NOT NULL CHECK (isfinite(effective_from)),
effective_to date NOT NULL CHECK (isfinite(effective_to) AND effective_to>=effective_from),
local_time time(0) NOT NULL CHECK (local_time<'24:00:00'::time),
weekday smallint CHECK (weekday BETWEEN 1 AND 7),
time_zone varchar(64) NOT NULL,
created_by_staff_id uuid NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,schedule_id,revision),
FOREIGN KEY (hospital_id,schedule_id) REFERENCES hospitalflow_cleaning.schedules(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
```

### `schedule_occurrences`

Rezultati unik për datë lokale, me çastin UTC dhe kërkesën.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
schedule_id uuid NOT NULL,
schedule_revision integer NOT NULL,
request_id uuid NOT NULL UNIQUE,
local_date date NOT NULL CHECK (isfinite(local_date)),
due_at timestamptz(3) NOT NULL CHECK (isfinite(due_at)),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,schedule_id,local_date),
FOREIGN KEY (hospital_id,schedule_id,schedule_revision) REFERENCES hospitalflow_cleaning.schedule_revisions(hospital_id,schedule_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_cleaning.request_details(hospital_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT
```


## Indekset dhe provat referenciale
- Tre çelësa të shtuar në skemat ekzistuese lidhin vendosjen me dhomën (`encounter_locations_room_evidence_key`), caktimin me detyrën dhe punëtorin (`task_assignments_execution_key`), dhe verifikimin me detyrën (`task_verifications_context_key`).
- Çelësat primarë dhe unikë kanë indekset përkatëse. `cleaning_requests_department_idx` shërben për radhën operative, `cleaning_requests_encounter_idx` për dëshminë e vendosjes dhe `cleaning_attempts_assignment_idx` për historikun e caktimit. Indeksi i pjesshëm ekzistues `task_assignment_one_active` mbron caktimin efektiv. Mbrojtja e verifikimit `task_verification_one_pending` dhe eskalimit `task_escalation_one_open` ruhet nga workflow.
- Provat, revizionet, detajet dhe rezultatet janë append-only. `protect_history` lejon vetëm përditësimet e parashikuara për kategorinë dhe versionin e shabllonit ose orarit. Ruhet edhe historiku i mbyllur nga trigger-at ekzistues.

## Gjurmueshmëria CL-01 deri CL-12

| Kërkesa | Entitetet dhe komanda | Leja dhe konteksti | Kriteri dhe prova PostgreSQL | Varësia API dhe mobile |
|---|---|---|---|---|
| CL-01 Krijimi i kërkesës | `service_requests`, `request_details`, `create_request` | `request.create.self/assisted/operational` me kontekstin përkatës | Dhomë e autorizuar, pa identifikues klinikë në pamje dhe retry atomik. Testet e pacientit, asistimit, vendndodhjeve dhe regjistrimit konkurrues | Endpoint me DTO të ndarë sipas burimit, formular dhe zgjedhje nga konteksti i autorizuar |
| CL-02 Radha e punëve | `task_queue`, detyrat dhe caktimet e workflow-t | `task.read.assigned/department` | Projektohen vetëm punët vetjake ose të departamentit. Testet RLS dhe izolimi | API me paginim të kufizuar dhe ekrane sipas rolit |
| CL-03 Caktimi i pastruesit | `assign_task`, `task_assignments` | `task.assign` dhe caktim organizativ aktiv | Vetëm një ofertë aktive, asnjë caktim ndërspitalor, histori në ricaktim. Gara e caktimit dhe prova e revokimit | Version i detyrës, zgjedhës personeli dhe dukje e konfliktit |
| CL-04 Pranimi i detyrës | `respond_assignment`, `task_assignments` | `task.accept` për anëtarin aktual | Dy pranime konkurruese japin një rezultat të vlefshëm. Dështojnë përdoruesi tjetër dhe versioni i vjetruar | Komandë e deduplikuar dhe afishim i statusit |
| CL-05 Fillimi | `start_task`, `execution_attempts` | `task.execute` për të caktuarin që e pranoi | Fillimi kërkon gjendjen e duhur dhe zonën aktive. Testet e tranzicionit dhe ricaktimit | Ekran i ekzekutimit dhe versioni aktual |
| CL-06 Prioriteti | `set_priority`, `tasks`, `service_requests` | `priority.manage` në departament | Prioritet operacional, kontrolli i pacientit refuzohet, versionet rriten. Testi i prioritetit dhe eskalimit | Komandë e mbikëqyrësit dhe renditje në ekran |
| CL-07 Checklista | `publish_checklist`, `record_check`, `item_results` | `checklist.manage` për konfigurimin dhe `checklist.record` për autorin e caktuar | Revizion historik, dëshmi unike, pa përjashtim të pikës së detyrueshme. Testet e publikimit, garës dhe rollback-ut | Ekran për revizionin fiks dhe deklarimin e rezultateve |
| CL-08 Dorëzimi | `submit_completion`, `submissions`, `task_verifications` | `task.completion.submit` dhe caktim i pranuar | Pikat e detyrueshme të regjistruara, verifikim në pritje i lidhur me një përpjekje. Testi i dorëzimit dhe garës | Komandë me version dhe afishim i pikave të paplotësuara |
| CL-09 Verifikimi | `verify_completion`, `finish_request` | `task.verify` për mbikëqyrës të pavarur. `task.assign` për mbyllje | Vetëverifikimi dhe provat e dështuara refuzohen. Gara e verifikimit dhe anulimit | Ekran i vendimmarrjes, autorizim i veçantë dhe versionim |
| CL-10 Ripunimi | `verification_rejections`, `execution_attempts` dhe refuzimi workflow | `task.verify` me arsye të strukturuar | Përpjekje e re e lidhur me refuzimin dhe histori e pandryshueshme. Testi i dështimit dhe ribërjes | Komandë e refuzimit dhe checklist e re |
| CL-11 Oraret | `schedules`, `schedule_revisions`, `schedule_occurrences` | `schedule.manage` në departament | Një gjenerim për orar dhe datë lokale, revizione aktive, DST dhe kufij të vlefshëm. Testet e orarit | API e konfigurimit dhe orkestrimi i ardhshëm. Ekran i kalendarit |
| CL-12 Historiku | `read_history`, `read_checklist`, `own_requests` | `audit.read` për mbikëqyrësin. Lexim i kufizuar sipas rolit për të tjerët | Historik, arsye dhe revizione të mbrojtura. Testet e provës korrigjuese, pacientit dhe manipulimit të auditit | Endpoint i historikut dhe paraqitje e ndryshme për pacientin dhe stafin |

Implementimi dhe provat i përkasin kontratës së databazës. [Suita e pastrimit](../../backend/test/database/cleaning.db-spec.ts) · [Backlog-u dhe integrimi i ardhshëm](cleaning-compatibility.md#backlog-u)


## Regjistri i validimit më 2 dhjetor 2026

| Komanda ose prova | Kodi i daljes dhe rezultati |
|---|---|
| `npm.cmd run build` | 0. Build-i NestJS dhe gjenerimi paraprak kaluan |
| `npm.cmd test` | 0. 20/20 teste unit |
| `npm.cmd run test:e2e` | 0. 5/5 teste E2E |
| `npm.cmd run lint` | 0. Ekzekutimi i fundit kaloi pa paralajmërime në skedarët e kontrolluar |
| `npx.cmd --no-install tsc --noEmit` | 0 në backend dhe 0 në mobile |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | 0 për të dyja. Prisma CLI, Client dhe Adapter PG në 7.10.1 |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>` | 0. 235/235 në 10 suita. 215 ekzistuese dhe 20 të reja në PostgreSQL 18.0 në loopback |
| `prisma migrate deploy` nga fixture | 0. Instalimi i pastër me dhjetë migrime, përditësimi nga P02.09 dhe përsëritja. U ruajtën rreshtat ekzistues dhe nëntë checksum-et |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` nga fixture | 0. Pa diferenca të modelueshme në Prisma. RLS dhe privilegjet verifikohen veçmas në katalog |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-fund` | 0. Artefakt i izoluar me 131 paketa dhe import të modelit të pastrimit, Prisma Client dhe Adapter PG. Në loopback, `/health` dha 200 dhe `/health/ready` dha 503 me databazë sintetike të paarritshme |
| `npm.cmd audit --json` | Kodi fillestar 1 me dy paketa të identifikuara. Kodi pas patch-it 0 me zero gjetje |
| `npm.cmd audit --omit=dev --json` | 0 para dhe pas patch-it. Zero gjetje në të dy ekzekutimet |
| `git diff --check`, `git status --short --branch` | 0 për të dyja. Dega `feature/hospitalflow-one-architecture`. Git raportoi paralajmërime ekzistuese LF/CRLF dhe ndryshime pa commit |

Kaluan 260 teste automatike. Ngritja e fixture-s së pastrimit mori 53,197 s, shuma e kohëve të testeve 5,551 s dhe suita e pastrimit me ngritje dhe mbyllje 62,061 s. Ekzekutimi i plotë PostgreSQL mori 238,94 s me tri workere. Koha e fixture-s përfshin krijimin e instancës, migrimet dhe të dhënat sintetike.

Provat reale konfirmuan refuzimin e dhomës së pacientit tjetër, lidhjen e infermierit me ekipin e saktë, refuzimin e caktimit ndërspitalor dhe mbrojtjen nga thirrjet e përgjithshme të workflow-t. Garat e caktimit, pranimit, verifikimit dhe mbylljes pranuan vetëm gjendjen e vlefshme. Garat e riprovimit dhe gjenerimit kthyen të njëjtin rezultat. Rollback-u i qëllimshëm ruajti versionin paraprak dhe tërhoqi dëshminë, ngjarjen, outbox-in dhe çelësin idempotent. Okupimi aktiv i shtratit, rezervimi P02.09 dhe kushti i inspektimit P02.08 u provuan me rreshta dhe funksione të domenit përkatës.

Instalimi fillestar identifikoi një emër lejeje me nënvizim që nuk përputhej me rregullin IAM. U përdor `cleaning.task.completion.submit`. Testi i ndryshimit të dëshmisë identifikoi leximin e një kolone versioni në tabelë append-only, që u korrigjua në trigger. Pritja për automjetin u përshtat me fazën reale `ON_MISSION` dhe tani verifikon gjendjen e plotë para dhe pas pastrimit. Renditja e kryer tashmë nga PostgreSQL eliminoi një paralajmërim lint-i në test.

### Patch-i i varësive të zhvillimit

Auditi fillestar gjeti `@nestjs/cli@12.0.12 → minimatch@11.0.5`. Tre këshillimet i përkisnin `minimatch` dhe npm raportoi dy paketa të prekura në zinxhir. U përdor `npm.cmd install --save-dev --save-exact @nestjs/cli@12.0.15 --ignore-scripts --no-audit --no-fund` dhe më pas të dy auditimet eksplicite. [GHSA-cf2h-pxjq-68xw](https://github.com/isaacs/minimatch/security/advisories/GHSA-cf2h-pxjq-68xw) · [GHSA-c859-jr93-m5j4](https://github.com/isaacs/minimatch/security/advisories/GHSA-c859-jr93-m5j4) · [GHSA-hqmv-qgp3-jx75](https://github.com/isaacs/minimatch/security/advisories/GHSA-hqmv-qgp3-jx75) · [NestJS CLI 12.0.15](https://github.com/nestjs/nest-cli/releases/tag/12.0.15)

| Paketa në lockfile | Para → pas |
|---|---|
| `@nestjs/cli` | 12.0.12 → 12.0.15 |
| `minimatch` | 11.0.5 → 11.0.9 |
| `@angular-devkit/core`, `schematics`, `schematics-cli` | 22.2.6 → 22.2.7 |
| `commander` | 15.0.0 → 15.1.0 |
| Kopjet e brendshme të `@angular-devkit/core` dhe `@angular-devkit/schematics` nën `@nestjs/schematics` | 22.2.7 → të deduplikuara |
| Prisma CLI, Client dhe Adapter PG | 7.10.1 → 7.10.1 |

### SHA-256 të migrimeve në disk

| Migrimi | SHA-256 |
|---|---|
| `20261130110000_create_hospital_foundation` | `abbaa7da90db1db300f6ce137b07e6fe624c71ce036b8638913cb48910b0f897` |
| `20261130120000_create_identity_authorization` | `62f8fec69e3f83dbb06f7e5106267fa83a63b46c7af562ab5cc8e88157a90178` |
| `20261130130000_create_hospital_organization` | `d88930be48b785a601c4cc238d381f11a034a007de4f23eda7469b81b484f37e` |
| `20261130140000_create_patient_staff_foundation` | `3b2d09d7192fb4ffb4b24c0ece4a89831e9c13d10043814098c4545c991a95c6` |
| `20261130150000_create_shared_workflow` | `607ce3b0c48e98705bef65e9108e73599c823ad925d78a997289abf2732716d5` |
| `20261130160000_create_clinical_coordination` | `7f55c875e7182d6bfbfe7f99f8413d62b29edc0f2dd29f39e8c53fb4b79355b9` |
| `20261130170000_create_appointment_scheduling` | `8d2c85953122ee3e665284bab4fbcffcf6bc00ac3fe2fd892c09196043203e36` |
| `20261130180000_create_ambulance_foundation` | `963fd8f2c584b41a95bcdf9ab754f348be5680bd048d924bae596ae88630638f` |
| `20261201190000_create_emergency_coordination` | `093e6339cddc0082fa40fcd34d8f48db376e956f79b071ae5b1081a26f555843` |
| `20261202100000_create_cleaning_and_hygiene` | `cde42f9ffd58caa5f27984436c21d95c91ae4e6a1186740f0db9d466195fe75d` |
