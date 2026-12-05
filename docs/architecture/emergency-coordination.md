# P02.09 — Emergency Dispatch Connect dhe Emergency Team Connect

Migrimi [20261201190000_create_emergency_coordination](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql) shton bazën e koordinimit të rasteve në `hospitalflow_emergency`. `hospitalflow_ambulance` vazhdon të zotërojë misionin, automjetin, turnin, caktimin, pacientin paraspitalor, destinacionin, GPS-in, ETA-n, njoftimet dhe dorëzimin dërgues. [Kontrata historike nga P02.08](emergency-coordination-contract.md) përshkruan pikën e nisjes. [Gjurmueshmëria](emergency-coordination-traceability.md) lidh katalogët e propozuar me SQL dhe provat.

## Rrjedha operacionale

1. Dispeçeri krijon rastin me një referencë unike brenda spitalit. Versioni fillestar i vendndodhjes është `UNKNOWN`. Raporti dhe verifikimi njerëzor shtojnë revizione me autor, burim dhe kohë. Gjerësia dhe gjatësia janë një çift opsional. Përshkrimi kufizohet në 200 karaktere dhe përdoret për orientim. Prioriteti i workflow-t është operacional. Një mjek emergjence i nominuar në rast regjistron dëshminë minimale `UNKNOWN` ose `HUMAN_ASSESSMENT_RECORDED`. Katalogu klinik i triazhit kërkon specifikim dhe miratim.
2. `available_ambulances` shfaq turnet aktive me gatishmëri të vlefshme në spitalin e dispeçerit dhe mund të filtrojë sipas një aftësie të konfiguruar. `assign_mission` dhe `reassign_mission` e verifikojnë përsëri aftësinë, kur kërkohet, dhe thërrasin funksionin përkatës të P02.08. Lidhja regjistron revizionin efektiv të vendndodhjes në çastin e caktimit. Revizionet pasuese lexohen me `read_incident`. Udhëzimi dhe navigimi i ekuipazhit mbeten integrime të mëvonshme.
3. Dispeçeri mund të lidhë disa misione të të njëjtit spital, secilin me një rast. P02.08 lejon një pacient për mision. Dispeçeri lexon fazën, refuzimin, versionin dhe përparimin nga misioni autoritativ. Rialokimi i zakonshëm i paraprin pranimit. Mbështetja shtesë regjistrohet në `hospitalflow_ambulance.support_requests`. Mbyllja e mbështetjes evidentohet nga aktori, pa pretenduar dërgim ose përgjigje të jashtme.
4. Udhëheqësi i ekuipazhit zgjedh destinacionin me P02.08. Dispeçeri hap një ofertë me `offer_incoming`. Funksioni nxjerr spitalin pritës nga revizioni efektiv i destinacionit dhe departamentin nga konfigurimi i atij spitali. Një profesionist i autorizuar i departamentit e konfirmon ofertën dhe bëhet koordinatori i atij rasti. Paneli i departamentit jep ID, gjendje, version dhe kohë. Të dhënat e dërguesit kërkojnë kontekst të rastit.
5. Koordinatori cakton ekipin dhe rezervon dhomën sipas konfigurimit. Anëtarët e caktuar japin konfirmimin individual dhe profesionistët japin disponueshmëri të afatizuar. Punët e përgatitjes kanë përcaktim, person përgjegjës dhe dëshmi të dallueshme. Përgjegjësia administrative e stafit, rezervimi ekskluziv i dhomës dhe gatishmëria administrohen për çdo rast.
6. Koordinatori ose një anëtar i konfirmuar mund të regjistrojë vëzhgimin e mbërritjes gjatë qasjes ose pritjes. Evidenca mban fazën e deklaruar nga ekuipazhi dhe gatishmërinë në atë çast. Vëzhgimi `DISCREPANCY` ruhet dhe mbetet efektiv deri në një vëzhgim të ri. GPS-i, deklarimi `AT_HOSPITAL`, vëzhgimi pritës dhe pranimi klinik kanë evidencë të veçantë.
7. Rishikimi krijon versionin 1 nga dorëzimi P02.08 në `HANDOVER_PENDING`. Mjekët dhe infermierët e ekipit me konfirmim rishikojnë versionin aktual. Çdo kërkesë e detyrueshme për sqarim bllokon pranimin e atij versioni. Ekuipazhi dërgues përgjigjet duke shtuar version. `UNABLE_TO_CLARIFY` mbetet bllokues. Mjeku pritës që pranon duhet të ketë vetë rishikimin e fundit pozitiv të versionit aktual dhe një vëzhgim aktual `OBSERVED`. Arsyet e shtyrjes dhe sqarimit janë kode të strukturuara.
8. `accept_handover` regjistron pranimin dhe krijon transferimin në një transaksion. Spitali i njëjtë ripërdor pacientin aktiv të episodit paraspitalor. Spitalet e ndryshme krijojnë një identitet lokal `TEMPORARY` me referencë të rastësishme. Në të dyja rastet krijohet një episod lokal `EMERGENCY` në `REGISTERED`, i audituar nga Care. Tabela e transferimit lidh identitetet dhe provat e dy palëve me FK. Qasja e mëtejshme te kartela dhe caktimi i ekipit klinik vijojnë përmes autorizimit të Care.
9. Pas commit-it, udhëheqësi dërgues thërret `complete_transport`. Kontrollohen transferimi dhe mbyllja e mbështetjes së hapur. Misioni dhe caktimi mbyllen si `COMPLETED`, automjeti kalon në `RECOVERY_REQUIRED`. Inspektimi i ri, pastrimi dhe furnizimi mbeten kushte për rikthimin e mëvonshëm në `AVAILABLE`. Dispeçeri mbyll rastin vetëm kur misionet e lidhura dhe mbështetjet e detyrueshme kanë zgjidhje. Episodi i spitalit mund të vazhdojë pas mbylljes administrative.

## Ndarja e kontrolluar ndërspitalore

`incoming_cases` është oferta dhe regjistri i grantit për një mision e një revizion destinacioni. FK-të lidhin hyrjen me rastin dërgues, misionin dhe destinacionin e saktë që emërton spitalin pritës. Rasti ofron vetëm fushëveprimin `EMERGENCY_COORDINATION_V1`. Një ofertë e hapur ekzekutohet nga dispeçeri pronar, ndërsa departamenti pritës e aktivizon me konfirmim njerëzor. Shkëmbimi vlen për grantin aktiv në `ACKNOWLEDGED`. Revokimi eksplicit, devijimi i destinacionit, përfundimi i misionit pa transferim dhe transferimi e mbyllin grantin. Për destinacion të ri kërkohet ofertë dhe konfirmim i ri. Oferta e një revizioni të revokuar ruhet si histori dhe hapja e saj sërish kërkon një protokoll të miratuar.

Pas konfirmimit, projeksionet operacionale dhe telemetria kërkojnë koordinatorin që pranoi ofertën ose anëtarin e caktuar që e ka konfirmuar rolin e vet. Anëtarësia në departament mundëson panelin me metadata minimale dhe marrjen e ofertave të reja. Evidenca paraspitalore kërkon anëtarësi të konfirmuar në ekipin aktiv të atij rasti dhe leje rishikimi. Projeksioni jep kategorinë, kohën, deri në 40 dëshmi aktuale, versionin e dorëzimit dhe praninë e sqarimit. Kartelat e dërguesit, historiku i GPS-it, identiteti i pacientit dhe të dhënat personale të ekuipazhit mbeten në domenet e tyre.

`track_incoming` jep mostrën e fundit me burim, kohë, koordinata, saktësi dhe shenjën `stale` pas 60 sekondash. ETA është vlerësim i ekuipazhit për destinacionin aktual. Pas pesë minutash ose pas orës së parashikuar fusha bëhet e padisponueshme. Pragu ekzistues 100 m për deklarimin manual `NEARBY` përshkruan saktësinë e matur. Distanca reale dhe mbërritja kërkojnë prova të veçanta. Marrësi regjistron marrjen dhe konfirmimin njerëzor veçmas për PRE_ARRIVAL dhe NEARBY. Këto veprime nuk ndryshojnë shenjën `published_at` të outbox-it.

`send_message` ruan kode operacionale të mbyllura për dispeçerin, ekuipazhin dhe ekipin pritës. Mesazhi ndërspitalor kërkon të njëjtin grant dhe një mision aktiv. `acknowledge_message` verifikon audiencën dhe regjistron një konfirmim njerëzor. Dorëzimi real kërkon publisher dhe kanal të veçantë. Revokimi ndalon lexime të ardhshme të autorizuara. Të dhënat e lexuara tashmë nuk fshihen në pajisjet pritëse nëpërmjet revokimit. Marrëveshjet ndërspitalore, politikat e mbajtjes së të dhënave dhe validimi ligjor e klinik janë parakushte dislokimi.

## Rregullat e gatishmërisë dhe përgatitjes

Konfigurimi i kësaj pakete përdor një departament pritës për spital. Administratori përcakton tipin e dhomës kur kërkohet rezervim, anëtarët e domosdoshëm të ekipit, kontrollet dhe nëse kërkohet mbështetje specialistike. Katalogët janë shtues. Anëtarët mund të mbyllen dhe të shtohen përsëri pasi ekipi të lirohet. Skema e turneve të personelit pritës dhe ndryshimi i konfigurimit gjatë rasteve aktive kërkojnë kontratë pasuese.

Disponueshmëria deklarohet nga vetë profesionisti deri në 24 orë ose tërhiqet me vlerë `NULL`. Për ekipin e përgjigjes së caktuar përdoret ekskluziviteti i ekipit dhe i personelit të caktuar. Ky është kufizim i rezervimit klinik të këtij moduli. Koordinatori mund të mbikëqyrë disa raste, profesionistët mund të figurojnë në disa konfigurime dhe specializimi është kontratë e veçantë. Statusi i punësimit, roli IAM dhe përgjigjja e specialistit janë prova të ndryshme. Verifikimi i licencës kërkon burim real.

Dhoma duhet të lidhet me departamentin e konfiguruar dhe dhoma, kati, ndërtesa e reparti përkatës duhet të jenë aktivë. Një kufizim unik i pjesshëm mbron rezervimin aktiv të dhomës. Lirimi është eksplicit ose i atribuohet mbylljes së grantit pa transferim. Pas transferimit rezervimi mund të lirohet nga departamenti pritës sipas procesit të vet. Rezervimi ruan veçmas procedurat e pastrimit, okupimin e shtretërve dhe regjistrimin klinik. Pajisjet mbulohen nga përcaktime dhe dëshmi kontrolli. Rezervimi i aseteve fizike të pajisjeve pret katalogun e inventarit.

Gatishmëria kërkon ekip aktiv, konfirmimin dhe disponueshmërinë e anëtarëve të domosdoshëm, dhomën kur është konfiguruar, kontrollin `PASS` të fundit për secilin parakusht dhe mbështetjen specialistike të konfirmuar kur është e detyrueshme. Hash-i i gjendjes lidh konfirmimin me caktimin, rezervimin, deklaratat dhe provat efektive. Projeksioni e rivlerëson çdo herë. Ndryshimi i burimit ose skadimi i disponueshmërisë mund të kërkojë konfirmim të ri. Një profesionist mund të regjistrojë mbërritje edhe me gatishmëri të paplotë. Hapat klinikë të pranimit varen nga evidenca e mbërritjes dhe handover-i. Politika fizike e pritjes së jashtëzakonshme përcaktohet nga spitali.

## Gjendjet dhe tranzicionet

| Objekti dhe tranzicioni | Aktori dhe kushti | Evidenca |
|---|---|---|
| Rast i ri → `REPORTED` | Dispeçer aktiv me `case.create` dhe referencë të lirë | `case.registered`, revizion i panjohur |
| `REPORTED` → `COORDINATING` | Dispeçer pronar me `mission.assign`, version aktual, lidhje ose rezervim P02.08 | `mission.linked`, `mission.assigned` kur ka rezervim të ri |
| Rast i hapur → `CLOSED` ose `CANCELLED` | Dispeçer pronar me `case.close`, rezultat eksplicit, misione terminale dhe pa mbështetje të hapur që bllokon mbylljen. Anulimi i raportit pranon vetëm misione të anuluara | `case.closed`, ruhet rezultati |
| Destinacion efektiv → `OFFERED` | Dispeçer pronar me `sharing.manage`, departament aktiv i konfiguruar | `sharing.authorized`, `incoming.offered` |
| `OFFERED` → `ACKNOWLEDGED` | Profesionist i departamentit me `incoming.acknowledge` | `incoming.acknowledged`. Aktori bëhet koordinatori |
| `OFFERED/ACKNOWLEDGED` → `REVOKED/SUPERSEDED` | Refuzim, revokim nga pala kompetente ose trigger mbi destinacionin apo misionin e mbyllur. Burimet lokale të hapura lirohen dhe kërkesat aktive specialistike anulohen | `sharing.revoked` ose `sharing.superseded`, ngjarje lirimi |
| Caktim ekipi → konfirmime individuale → lirim | Koordinator ose anëtar i konfirmuar me `team.assign`, anëtarët e caktuar me `team.acknowledge`. Roster-i i caktimit ruhet deri në lirim | `team.assigned`, `team.acknowledged`, `team.released` |
| Dhomë e rezervuar → lirim | Pjesëmarrës pritës me `room.reserve`, dhomë e tipit dhe topologjisë së lejuar. Lirimi i dedikuar kërkon edhe `team.assign` | `room.reserved`, `room.released` |
| Përcaktim → përgatitje e caktuar → rezultat | Koordinatori/ekipi cakton një anëtar. Anëtari që e ka konfirmuar caktimin e regjistron `PASS`, `FAILED` ose `UNAVAILABLE` | `preparation.assigned` dhe ngjarje e rezultatit |
| Specialist `REQUESTED` → `ASSIGNED` → `ACCEPTED` → `RESOLVED` | Çdo caktim i lidhur me specializim efektiv. Pranimin dhe zgjidhjen i jep specialisti i zgjedhur. Koordinimi mund të anulojë fazat aktive me `specialist.manage` | `specialist.requested/assigned/accepted/resolved/cancelled` |
| Gatishmëri e konfirmuar → e vlefshme sa kohë provat përputhen | Anëtar i caktuar dhe i konfirmuar me `readiness.confirm`. Projeksioni verifikon hash-in me gjendjen aktuale | `readiness.confirmed` dhe konfirmime historike |
| Vëzhgim `OBSERVED/DISCREPANCY` | Koordinator ose anëtar i konfirmuar me `arrival.confirm`. Udhëtimi operativ dhe destinacioni efektiv verifikohen | `arrival.observed/discrepancy` |
| Dorëzim i paraqitur → shqyrtim, sqarim ose shtyrje | Anëtar i konfirmuar me `handover.review`. Udhëheqës dërgues i misionit përgjigjet me `ambulance.handover.submit` | `handover.reviewed/clarification_required/deferred/clarified` |
| `ACKNOWLEDGED` → `TRANSFERRED` | Mjek i ekipit aktiv me `handover.accept` dhe `responsibility.transfer`. Version aktual, shqyrtim nga mjeku që pranon, mbërritje pozitive dhe sqarimet e zgjidhura | `handover.accepted`, `responsibility.transferred`, Care audit |
| Mision `HANDOVER_PENDING` → `COMPLETED` | Udhëheqës i caktuar me `ambulance.mission.complete`, transferim efektiv dhe pa kërkesë të hapur mbështetjeje | `mission.completed` dhe audit i misionit, caktimit e rikuperimit ekzistues |

Funksionet refuzojnë autorizimin e pamjaftueshëm me `42501`, versionin e vjetruar me `40001`, konfliktet unike me `23505` dhe parakushtet e paplotësuara me `23514`. Ndryshimet e statusit, auditi, outbox-i dhe rezultati idempotent përfshihen në të njëjtin transaksion.

## Autorizimi dhe transaksionet

Paketa shton 28 leje, 45 lidhje rol–leje dhe përdor rolet ekzistuese. Prefiksi i lejeve më poshtë është `emergency.`.

| Roli | Lejet e reja | Kufiri i kontekstit |
|---|---|---|
| `HOSPITAL_ADMIN` | `resources.configure` | Departamenti, tipi i dhomës, ekipi, anëtarët, kontrollet lokale |
| `EMERGENCY_DISPATCHER` | `case.create`, `case.read`, `case.manage`, `case.close`, `location.verify`, `resource.read`, `mission.assign`, `support.coordinate`, `sharing.manage`, `communication`, `audit.read` | Spitali aktiv dhe rasti i origjinuar. Caktimi dhe destinacioni kontrollohen edhe nga kontrata P02.08 |
| `EMERGENCY_DOCTOR`, `EMERGENCY_NURSE` | `incoming.read`, `incoming.acknowledge`, `sharing.revoke`, `team.assign`, `team.acknowledge`, `readiness.confirm`, `room.reserve`, `room.prepare`, `equipment.prepare`, `specialist.manage`, `specialist.respond`, `arrival.confirm`, `handover.review`, `communication` | Departament aktiv, kontekst i ofertës, konfirmimit, ekipit ose specializimit sipas operacionit |
| `EMERGENCY_DOCTOR` | Gjithashtu `classification.record`, `handover.accept`, `responsibility.transfer` | Mjek i nominuar në rast ose mjek i ekipit pritës të konfirmuar |
| `PARAMEDIC`, `AMBULANCE_DRIVER` | `communication` | Ekuipazh aktual në mision të lidhur. Sqarimi dhe kompletimi përdorin lejet klinike ekzistuese të P02.08 |

Tabela nuk i jep rolit klinik të drejta me vetë emrin e rolit. IAM kërkon profil aktiv, spital aktiv, anëtarësi aktive, staf aktiv dhe caktim roli efektiv. Funksionet shtojnë kontekstin sipas operacionit. Backend-i duhet të përdorë `DatabaseService.transactionAs` me identitetin e verifikuar nga aplikacioni. Kredenciali i rolit runtime është i besuar vetëm në backend dhe nuk shpërndahet te klienti.

| Rol databaze | Skema dhe funksionet | Tabelat P02.09 |
|---|---|---|
| Pronari i migrimeve | Zotëron skemën, tabelat dhe funksionet. Bypass-i i pronarit përdoret nga funksionet definer me kontrolle eksplicite | Përgjegjësi operacionale e kufizuar dhe trigger për historikun |
| `hospitalflow_runtime` | `USAGE` dhe `EXECUTE` vetëm për hyrjet e listuara në migrim. Funksionet definer përdorin `search_path = pg_catalog, pg_temp` dhe referenca të kualifikuara | Asnjë grant direkt. Të 25 tabelat kanë RLS dhe politikën restriktive `emergency_runtime_deny` me `USING (false)` dhe `WITH CHECK (false)` |
| `hospitalflow_identity_sync`, `anon`, `authenticated`, `PUBLIC` | Pa `USAGE` ose hyrje të P02.09 | Pa grante direkte |

Rendi i zakonshëm është spitali dërgues dhe revizioni ekzistues `ambulance.operating_revisions`, pastaj spitali pritës dhe `receiving_revisions`, pastaj konteksti efektiv i aktorit dhe burimeve. Rishikimi, sqarimi, transferimi dhe revokimi përdorin të njëjtat porta si ndryshimi i destinacionit. Shkrimet rrisin revizionin. Leximet e mbrojtura marrin `FOR SHARE` dhe rivlerësojnë kushtet. `READ COMMITTED` lejon leximin e gjendjes së sapokomituar pas pritjes. Një snapshot më i vjetër mund të marrë `40001`. Roli dhe anëtarësia verifikohen në të njëjtin transaksion. Rezervimet kanë indekse unike të pjesshme, ndërsa transferimi ka çelësa unikë për mision, dorëzim, rast pritës dhe episod të ri. Shkrimet pritëse vetëm për konfigurim, panel administrativ dhe lirimin lokal marrin portën pritëse dhe nuk kërkojnë më pas portën dërguese. [PostgreSQL 18 për izolimin](https://www.postgresql.org/docs/18/transaction-iso.html) dhe [sigurinë e rreshtave](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

Kontrata e aplikacionit përdor një operacion koordinimi për transaksion. Kërkesa e tepruar që bashkon disa çifte spitalesh mund të kërkojë riprovim të gjithë transaksionit pas `40001` ose `40P01`. Konflikti i versionit kërkon rilexim para ndryshimit të komandës. E njëjta komandë riprovohet me të njëjtin çelës. `workflow.claim` lidh spitalin, subjektin, operacionin, çelësin dhe hash-in e parametrave. Funksioni verifikon autorizimin aktual para rezultatit të ruajtur. Disa veprime me dëshmi unike, si marrja e të njëjtit alarm, kthejnë të njëjtën dëshmi me çelësa të ndryshëm pasi kontrollojnë kontekstin. Përgjigjja mbetet e mbrojtur pas revokimit. Nuk ka retry të heshtur në databazë.

Auditi shton `emergency.*` te `workflow_events` me aktorin, spitalin, burimin, ID të rastit/misionit sipas nevojës dhe ID transaksioni. Outbox-i v1 përdor `{ version: 1, resourceId }` me tipin e ngjarjes dhe tenant-in në kolonat ekzistuese. Eventet ndërspitalore regjistrohen për secilën palë kur është e nevojshme. Identifikuesit teknikë u nënshtrohen të njëjtave kufizime. Payload-i nuk përmban koordinata, përshkrim incidenti, GPS, shënim klinik ose identitet pacienti.


## Modeli relacional

```mermaid
erDiagram
    SPITALI ||--o{ RASTI : zotëron
    RASTI ||--|{ VENDNDODHJA : dokumenton
    RASTI ||--o{ KLASIFIKIMI : përmban
    RASTI ||--o{ LIDHJA_E_MISIONIT : koordinon
    MISIONI_P02_08 ||--o| LIDHJA_E_MISIONIT : lidhet
    LIDHJA_E_MISIONIT ||--o{ RASTI_PRITES : hap
    DESTINACIONI_P02_08 ||--o| RASTI_PRITES : cakton
    SPITALI ||--o| NJESIA_PRITESE : konfiguron
    NJESIA_PRITESE ||--o{ RASTI_PRITES : merr
    NJESIA_PRITESE ||--o{ EKIPI : regjistron
    EKIPI ||--o{ ANETARI : përbëhet
    RASTI_PRITES ||--o{ CAKTIMI_I_EKIPIT : rezervon
    CAKTIMI_I_EKIPIT ||--o{ ANETARI_I_CAKTUAR : ruan
    RASTI_PRITES ||--o{ REZERVIMI_I_DHOMES : rezervon
    DHOMA_ORG ||--o{ REZERVIMI_I_DHOMES : lidhet
    RASTI_PRITES ||--o{ PERGATITJA : kërkon
    PERCAKTIMI ||--o{ PERGATITJA : standardizon
    PERGATITJA ||--o| REZULTATI : provon
    RASTI_PRITES ||--o{ KERKESA_SPECIALISTIKE : përcakton
    RASTI_PRITES ||--o{ KONFIRMIMI_I_GATISHMERISE : ruan
    RASTI_PRITES ||--o{ VEZHGIMI_I_MBERRITJES : ruan
    RASTI_PRITES ||--o{ MARRJA_E_ALARMIT : gjurmon
    ALARMI_P02_08 ||--o| MARRJA_E_ALARMIT : lidhet
    DOREZIMI_P02_08 ||--o{ VERSIONI_I_DOREZIMIT : zgjerohet
    RASTI_PRITES ||--o{ VERSIONI_I_DOREZIMIT : shqyrton
    VERSIONI_I_DOREZIMIT ||--o{ RISHIKIMI : dokumenton
    RASTI_PRITES ||--o| TRANSFERIMI : regjistron
    VERSIONI_I_DOREZIMIT ||--o| TRANSFERIMI : provon
    EPISODI_CARE ||--o| TRANSFERIMI : vazhdon
    LIDHJA_E_MISIONIT ||--o{ MESAZHI : lejon
    MESAZHI ||--o| KONFIRMIMI_I_MESAZHIT : evidentohet
```

Kardinalitetet ruajnë historinë. Indekset unike të pjesshme kufizojnë në një caktim dhe rezervim efektiv për një rast, një rast aktiv për ekip dhe dhomë, një caktim ekskluziv për person dhe një kërkesë specialistike aktive për rast dhe specializim. `assigned_members` ruan roster-in e zgjedhur nga konfigurimi i ekipit. `availability_declarations` mban revizione për stafin e njësisë. Historitë e grantit, handover-it dhe transferimit ruhen edhe pas lirimit të burimeve.

## Fjalori i të dhënave

Përkufizimet më poshtë përdorin emrat e PostgreSQL. Skema, tipat, fushat opsionale, parazgjedhjet, kufizimet dhe FK-të e plota deklarohen në [migrimin SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql) dhe tipat e aksesit në [Prisma](../../backend/prisma/schema.prisma). Të gjitha FK-të e tabelave të reja zbatojnë `ON DELETE RESTRICT` dhe `ON UPDATE RESTRICT`.

### `receiving_revisions`

Porta e burimeve dhe leximeve të spitalit pritës.

```sql
hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id),
revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0)
```

### `cases`

Rasti operacional, prioriteti, autorët, versioni dhe rezultati terminal.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id),
reference varchar(32) NOT NULL CHECK (reference COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
opened_by_staff_id uuid NOT NULL,
classifier_staff_id uuid,
priority hospitalflow_workflow.priority NOT NULL DEFAULT 'NORMAL',
status hospitalflow_emergency.case_status NOT NULL DEFAULT 'REPORTED',
outcome hospitalflow_emergency.case_outcome,
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
closed_at timestamptz(3),
UNIQUE (hospital_id,id),
UNIQUE (hospital_id,reference),
FOREIGN KEY (hospital_id,opened_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,classifier_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((outcome IS NOT NULL)=(closed_at IS NOT NULL)),
CHECK ((status IN ('CLOSED','CANCELLED'))=(closed_at IS NOT NULL)),
CHECK ((status='CANCELLED')=(outcome IS NOT DISTINCT FROM 'REPORT_WITHDRAWN'))
```

### `incident_locations`

Revizionet e raportit dhe verifikimit njerëzor të vendndodhjes.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
case_id uuid NOT NULL,
staff_id uuid NOT NULL,
revision integer NOT NULL CHECK (revision>=0),
source hospitalflow_emergency.location_source NOT NULL,
latitude decimal(9,6),
longitude decimal(9,6),
accuracy_meters integer CHECK (accuracy_meters BETWEEN 1 AND 100000),
description varchar(200) CHECK (description<>'' AND description !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,case_id,id),
UNIQUE (hospital_id,case_id,revision),
FOREIGN KEY (hospital_id,case_id) REFERENCES hospitalflow_emergency.cases(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((latitude IS NULL)=(longitude IS NULL)),
CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
CHECK (accuracy_meters IS NULL OR latitude IS NOT NULL),
CHECK ((source='UNKNOWN')=(latitude IS NULL AND description IS NULL))
```

### `classifications`

Dëshmi e atribuuar e klasifikimit minimal të lejuar.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
case_id uuid NOT NULL,
staff_id uuid NOT NULL,
revision integer NOT NULL CHECK (revision>0),
attestation hospitalflow_emergency.clinical_attestation NOT NULL,
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,case_id,revision),
FOREIGN KEY (hospital_id,case_id) REFERENCES hospitalflow_emergency.cases(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `case_missions`

Lidhje e vetme e çdo misioni me rastin, me versionin e vendndodhjes në caktim.

```sql
mission_id uuid PRIMARY KEY,
hospital_id uuid NOT NULL,
case_id uuid NOT NULL,
location_id uuid NOT NULL,
staff_id uuid NOT NULL,
linked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,case_id,mission_id),
FOREIGN KEY (hospital_id,case_id,location_id) REFERENCES hospitalflow_emergency.incident_locations(hospital_id,case_id,id),
FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `receiving_units`

Konfigurimi i departamentit pritës dhe kërkesave të burimeve.

```sql
hospital_id uuid PRIMARY KEY,
department_id uuid NOT NULL,
staff_id uuid NOT NULL,
room_type hospitalflow_org.room_type,
specialist_required boolean NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,department_id),
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `incoming_cases`

Oferta, destinacioni i saktë, audienca, granti dhe historiku i tyre.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
sender_hospital_id uuid NOT NULL,
case_id uuid NOT NULL,
mission_id uuid NOT NULL,
destination_id uuid NOT NULL,
sender_staff_id uuid NOT NULL,
acknowledged_by_staff_id uuid,
acknowledged_at timestamptz(3),
status hospitalflow_emergency.incoming_status NOT NULL DEFAULT 'OFFERED',
sharing_scope varchar(32) NOT NULL DEFAULT 'EMERGENCY_COORDINATION_V1' CHECK (sharing_scope='EMERGENCY_COORDINATION_V1'),
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ended_at timestamptz(3),
UNIQUE (hospital_id,id),
UNIQUE (hospital_id,id,department_id),
UNIQUE (sender_hospital_id,mission_id,destination_id),
UNIQUE (id,sender_hospital_id,mission_id,destination_id),
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id),
FOREIGN KEY (sender_hospital_id,case_id,mission_id) REFERENCES hospitalflow_emergency.case_missions(hospital_id,case_id,mission_id),
FOREIGN KEY (sender_hospital_id,mission_id,destination_id,hospital_id) REFERENCES hospitalflow_ambulance.destinations(hospital_id,mission_id,id,receiving_hospital_id),
FOREIGN KEY (sender_hospital_id,sender_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((acknowledged_by_staff_id IS NULL)=(acknowledged_at IS NULL)),
CHECK (status<>'OFFERED' OR acknowledged_at IS NULL),
CHECK (status NOT IN ('ACKNOWLEDGED','TRANSFERRED') OR acknowledged_at IS NOT NULL),
CHECK ((status IN ('REVOKED','SUPERSEDED','TRANSFERRED'))=(ended_at IS NOT NULL))
```

### `teams`

Konfigurimi lokal i ekipit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
retired_at timestamptz(3),
UNIQUE (hospital_id,department_id,id),
UNIQUE (hospital_id,code),
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id)
```

### `team_members`

Rolet e ekipit dhe individët e detyrueshëm sipas konfigurimit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
team_id uuid NOT NULL,
staff_id uuid NOT NULL,
duty hospitalflow_emergency.team_duty NOT NULL,
required boolean NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ended_at timestamptz(3),
UNIQUE (hospital_id,team_id,id,staff_id),
FOREIGN KEY (hospital_id,department_id,team_id) REFERENCES hospitalflow_emergency.teams(hospital_id,department_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `availability_declarations`

Dëshmi e afatizuar e disponueshmërisë së profesionistit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
staff_id uuid NOT NULL,
available_until timestamptz(3),
revision bigint NOT NULL CHECK (revision>=0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,staff_id,revision),
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK (available_until IS NULL OR isfinite(available_until))
```

### `team_assignments`

Konteksti i një ekipi të caktuar në një rast dhe lirimi i tij.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
incoming_id uuid NOT NULL,
team_id uuid NOT NULL,
staff_id uuid NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
released_at timestamptz(3),
UNIQUE (hospital_id,incoming_id,id),
UNIQUE (hospital_id,id,team_id),
FOREIGN KEY (hospital_id,incoming_id,department_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id,department_id),
FOREIGN KEY (hospital_id,department_id,team_id) REFERENCES hospitalflow_emergency.teams(hospital_id,department_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `assigned_members`

Roster-i i fiksuar i caktimit, konfirmimi individual dhe lirimi.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
assignment_id uuid NOT NULL,
team_id uuid NOT NULL,
member_id uuid NOT NULL,
staff_id uuid NOT NULL,
acknowledged_at timestamptz(3),
released_at timestamptz(3),
UNIQUE (hospital_id,assignment_id,staff_id),
FOREIGN KEY (hospital_id,assignment_id,team_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,id,team_id),
FOREIGN KEY (hospital_id,team_id,member_id,staff_id) REFERENCES hospitalflow_emergency.team_members(hospital_id,team_id,id,staff_id)
```

### `room_reservations`

Dhoma e rezervuar, autori dhe lirimi.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
room_id uuid NOT NULL,
staff_id uuid NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
released_at timestamptz(3),
UNIQUE (hospital_id,incoming_id,id),
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `preparation_definitions`

Katalogu i konfiguruar i kontrolleve për dhomë dhe pajisje.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
kind hospitalflow_emergency.preparation_kind NOT NULL,
mandatory boolean NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,department_id,id),
UNIQUE (hospital_id,department_id,code),
FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id)
```

### `preparations`

Kryerja e një kontrolli e caktuar në ekip, person dhe dhomë kur zbatohet.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
department_id uuid NOT NULL,
incoming_id uuid NOT NULL,
definition_id uuid NOT NULL,
assignment_id uuid NOT NULL,
assigned_staff_id uuid NOT NULL,
reservation_id uuid,
assigned_by_staff_id uuid NOT NULL,
version integer NOT NULL CHECK (version>0),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,incoming_id,definition_id,version),
UNIQUE (hospital_id,incoming_id,id,assigned_staff_id),
FOREIGN KEY (hospital_id,incoming_id,department_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id,department_id),
FOREIGN KEY (hospital_id,department_id,definition_id) REFERENCES hospitalflow_emergency.preparation_definitions(hospital_id,department_id,id),
FOREIGN KEY (hospital_id,incoming_id,assignment_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,incoming_id,id),
FOREIGN KEY (hospital_id,assignment_id,assigned_staff_id) REFERENCES hospitalflow_emergency.assigned_members(hospital_id,assignment_id,staff_id),
FOREIGN KEY (hospital_id,incoming_id,reservation_id) REFERENCES hospitalflow_emergency.room_reservations(hospital_id,incoming_id,id),
FOREIGN KEY (hospital_id,assigned_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `preparation_results`

Dëshmia e rezultatit për një caktim kontrolli.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
preparation_id uuid NOT NULL UNIQUE,
staff_id uuid NOT NULL,
result hospitalflow_emergency.preparation_result NOT NULL,
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (hospital_id,incoming_id,preparation_id,staff_id) REFERENCES hospitalflow_emergency.preparations(hospital_id,incoming_id,id,assigned_staff_id)
```

### `specialist_requests`

Asistenca sipas specializimit dhe fazat e përgjigjes.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
specialization_id uuid NOT NULL,
requested_by_staff_id uuid NOT NULL,
assigned_staff_id uuid,
status hospitalflow_emergency.support_status NOT NULL DEFAULT 'REQUESTED',
version integer NOT NULL DEFAULT 0 CHECK (version>=0),
accepted_at timestamptz(3),
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id),
FOREIGN KEY (hospital_id,requested_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,assigned_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK (status NOT IN ('ASSIGNED','ACCEPTED','RESOLVED') OR assigned_staff_id IS NOT NULL),
CHECK (status NOT IN ('ACCEPTED','RESOLVED') OR accepted_at IS NOT NULL)
```

### `readiness_attestations`

Konfirmimi i atribuuar dhe hash-i i parakushteve.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
assignment_id uuid NOT NULL,
staff_id uuid NOT NULL,
incoming_version integer NOT NULL CHECK (incoming_version>0),
prerequisite_hash varchar(64) NOT NULL CHECK (length(prerequisite_hash)=64),
confirmed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,incoming_id,incoming_version),
FOREIGN KEY (hospital_id,incoming_id,assignment_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,incoming_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `arrival_observations`

Vëzhgime të mbërritjes dhe mospërputhjeve, me kontekstin në çastin e shënimit.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
staff_id uuid NOT NULL,
observed_version integer NOT NULL CHECK (observed_version>0),
observation hospitalflow_emergency.arrival_kind NOT NULL,
declared_phase hospitalflow_ambulance.mission_status NOT NULL,
ready_at_observation boolean NOT NULL,
observed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,incoming_id,id),
UNIQUE (hospital_id,incoming_id,observed_version),
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

### `alert_receipts`

Lidhja e alarmit P02.08 me marrjen dhe konfirmimin njerëzor.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
sender_hospital_id uuid NOT NULL,
mission_id uuid NOT NULL,
destination_id uuid NOT NULL,
report_id uuid NOT NULL,
received_by_staff_id uuid NOT NULL,
received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
acknowledged_by_staff_id uuid,
acknowledged_at timestamptz(3),
UNIQUE (incoming_id,report_id),
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id),
FOREIGN KEY (sender_hospital_id,mission_id,destination_id,report_id) REFERENCES hospitalflow_ambulance.prearrival_reports(hospital_id,mission_id,destination_id,id),
FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((acknowledged_at IS NULL)=(acknowledged_by_staff_id IS NULL))
```

### `handover_versions`

Shtesat e versionuara të dorëzimit ekzistues P02.08.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
incoming_id uuid NOT NULL,
sender_hospital_id uuid NOT NULL,
mission_id uuid NOT NULL,
destination_id uuid NOT NULL,
handover_id uuid NOT NULL,
encounter_id uuid NOT NULL,
version integer NOT NULL CHECK (version>0),
staff_id uuid NOT NULL,
answer hospitalflow_emergency.clarification_answer,
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (incoming_id,id),
UNIQUE (incoming_id,version),
UNIQUE (incoming_id,id,handover_id,encounter_id),
FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id),
FOREIGN KEY (sender_hospital_id,mission_id,destination_id,handover_id,encounter_id) REFERENCES hospitalflow_ambulance.handovers(hospital_id,mission_id,destination_id,id,encounter_id),
FOREIGN KEY (sender_hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((version=1)=(answer IS NULL))
```

### `handover_reviews`

Shqyrtime, kërkesa për sqarim dhe shtyrje.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL,
handover_version_id uuid NOT NULL,
staff_id uuid NOT NULL,
action hospitalflow_emergency.review_action NOT NULL,
reason hospitalflow_emergency.review_reason,
incoming_version integer NOT NULL CHECK (incoming_version>0),
recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
UNIQUE (hospital_id,incoming_id,incoming_version),
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (incoming_id,handover_version_id) REFERENCES hospitalflow_emergency.handover_versions(incoming_id,id),
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
CHECK ((action='REVIEWED')=(reason IS NULL))
```

### `responsibility_transfers`

Pranimi unik me destinacion, pacient, episod dhe evidencë nga të dyja palët.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
hospital_id uuid NOT NULL,
incoming_id uuid NOT NULL UNIQUE,
sender_hospital_id uuid NOT NULL,
mission_id uuid NOT NULL UNIQUE,
destination_id uuid NOT NULL,
handover_id uuid NOT NULL UNIQUE,
handover_version_id uuid NOT NULL,
source_encounter_id uuid NOT NULL,
source_patient_id uuid NOT NULL,
sending_staff_id uuid NOT NULL,
receiving_staff_id uuid NOT NULL,
patient_id uuid NOT NULL,
encounter_id uuid NOT NULL UNIQUE,
arrival_id uuid NOT NULL,
transferred_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id),
FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id),
FOREIGN KEY (incoming_id,handover_version_id,handover_id,source_encounter_id) REFERENCES hospitalflow_emergency.handover_versions(incoming_id,id,handover_id,encounter_id),
FOREIGN KEY (sender_hospital_id,mission_id,source_encounter_id,source_patient_id) REFERENCES hospitalflow_ambulance.prehospital_encounters(hospital_id,mission_id,id,patient_id),
FOREIGN KEY (sender_hospital_id,sending_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,receiving_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id),
FOREIGN KEY (hospital_id,incoming_id,arrival_id) REFERENCES hospitalflow_emergency.arrival_observations(hospital_id,incoming_id,id),
CHECK (sender_hospital_id<>hospital_id OR source_patient_id=patient_id)
```

### `messages`

Komunikimet operacionale për audiencë të përcaktuar.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
sender_hospital_id uuid NOT NULL,
staff_id uuid NOT NULL,
mission_hospital_id uuid NOT NULL,
case_id uuid NOT NULL,
mission_id uuid NOT NULL,
incoming_id uuid,
destination_id uuid,
sender_context hospitalflow_emergency.message_audience NOT NULL,
audience hospitalflow_emergency.message_audience NOT NULL,
kind hospitalflow_emergency.message_kind NOT NULL,
created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (sender_hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id),
FOREIGN KEY (mission_hospital_id,case_id,mission_id) REFERENCES hospitalflow_emergency.case_missions(hospital_id,case_id,mission_id),
FOREIGN KEY (incoming_id,mission_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id),
CHECK ((incoming_id IS NULL)=(destination_id IS NULL)),
CHECK (sender_context<>audience),
CHECK ((incoming_id IS NOT NULL)=(sender_context='RECEIVING' OR audience='RECEIVING'))
```

### `message_acknowledgments`

Konfirmimi njerëzor nga konteksti marrës.

```sql
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
message_id uuid NOT NULL UNIQUE REFERENCES hospitalflow_emergency.messages(id),
hospital_id uuid NOT NULL,
staff_id uuid NOT NULL,
acknowledged_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id)
```

## Indekset dhe marrëdhëniet ndërmjet skemave

Çelësat primarë dhe unikë kanë indekset përkatëse. Indekset e pjesshme `team_members_active_staff`, `team_assignments_open_case`, `team_assignments_open_team`, `assigned_members_exclusive_staff`, `room_reservations_open_case`, `room_reservations_open_room`, `specialist_requests_open_kind` dhe `handover_reviews_one_clarification` zbatojnë kufizimet e gjendjeve aktive. `cases_dispatch_dashboard_idx`, `incoming_cases_dashboard_idx`, `case_missions_case_idx`, `messages_mission_idx` dhe `workflow_events_emergency_timeline_idx` mbështesin pamjet dhe historikun. Në skemën e ambulancës, çelësat `destinations_recipient_key`, `handovers_destination_key`, `prehospital_encounters_patient_key` dhe `prearrival_reports_destination_key` ankorojnë provat në kombinimin e plotë të tenant-it dhe entitetit.

Trigger-at `protect_history` dhe `protect_truncate` ruajnë identitetin dhe historinë. Dorëzimet e rishikuara, versionet, rezultatet dhe transferimet ruhen vetëm me shtim. Përditësimet e rezervimeve, deklaratave të pranimit dhe gjendjeve lejohen vetëm në fushat e përcaktuara. Kolonat e ownership-it, kufijtë e destinacionit dhe autori nuk mund të zëvendësohen. DDL-ja additive e P02.09 shton gjendjen `COMPLETED` te misioni dhe dispozita për caktimin. Trigger-i i misionit kërkon transferimin për destinacionin aktual dhe mbylljen e mbështetjes. Kujdesi spitalor dhe okupimi vazhdojnë përmes tabelave dhe rregullave të Care.

## Provat dhe kufijtë

[Suitat e PostgreSQL](../../backend/test/database) përdorin vetëm raste të krijuara nga fixture. [Suita P02.09](../../backend/test/database/emergency.db-spec.ts) mbulon përmirësimin nga tetë migrimet, kompaktësinë e skemës Prisma, rolet runtime, historikun, revokimin, caktimet konkurruese, verifikimin e përgjegjësisë, transferimin atomik dhe rikuperimin. Suitat e mëparshme mbajnë provat për caktime, ekipe, identitet, orare, konsultat dhe auditin.

Një grant lidhet me revizionin e destinacionit, ndërsa një transferim me episodin e vetëm paraspitalor të misionit. Raste ekuivalente nga kanale të ndryshme dhe episode të të njëjtit pacient kërkojnë identifikim të verifikuar dhe politikë reconciliation. Gatishmëria dhe marrja e përgjegjësisë në terren kërkojnë procedurat dhe verifikimin e profesionistëve realë. Testimi përdor vetëm simulime operacionale.
