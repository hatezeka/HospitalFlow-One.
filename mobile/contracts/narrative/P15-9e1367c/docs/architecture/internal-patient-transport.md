# P02.10.02 — Transporti i brendshëm i pacientit

P02.10.02 shton një bazë të databazës PostgreSQL 18 për transport brenda një
spitali. Kontrata e paketës miraton kërkesat, caktimin, marrjen e pacientit,
arritjen, dorëzimin, kthimin dhe transferimin e autorizuar të vendosjes.
Katalogu TR-01–TR-12 më poshtë vjen nga propozimi i paketës. Në dokumentet e
shqyrtuara nuk u gjet një katalog i miratuar më vete me këta identifikues.

## Burimet autoritative

| Fusha | Burimi |
| --- | --- |
| Spitali, identiteti dhe rolet | `hospitalflow.hospitals`, `hospitalflow_iam.application_profiles`, anëtarësimet, rolet dhe lejet ekzistuese |
| Personeli dhe ekipi klinik | `hospitalflow_care.staff`, caktimet departamentale dhe `care_team_assignments` |
| Pacienti dhe episodi | `hospitalflow_care.patients`, lidhjet ekzistuese të llogarisë dhe `encounters` |
| Vendosja klinike dhe zënia e shtratit | `hospitalflow_care.encounter_locations` dhe kontrata e transferimit P02.04 |
| Topologjia | `hospitalflow_org.departments`, `wards`, `buildings`, `floors`, `rooms`, `room_assignments`, `beds` |
| Kërkesa dhe puna operative | `hospitalflow_workflow.service_requests`, `tasks`, `task_assignments`, kufizimet e varësive, eskalimet dhe mbyllja ekzistuese |
| Evidenca e pastrimit | `hospitalflow_cleaning` dhe verifikimet e miratuara të workflow-t |
| Përgatitja e emergjencës | `hospitalflow_emergency.room_reservations` dhe kontratat e P02.09 |
| Provë e lëvizjes dhe plani | `hospitalflow_transport` |
| Audit, outbox dhe idempotencë | Tabelat ekzistuese `hospitalflow_workflow.workflow_events`, `outbox`, `idempotency` dhe auditi Care për vendosjen |

Një kërkesë `INTERNAL_TRANSPORT` lidhet me një detyrë të detyrueshme
`INTERNAL_MOVE`. Detyra përdor caktimin, pranimin dhe gjendjet e workflow-t.
Kryerja e veprimeve të domenit ruan gjurmë të veçanta për marrjen, arritjen
dhe dorëzimin. Workflow i zakonshëm mbron kërkesën dhe detyrën përmes
funksionit ekzistues të kufirit për kërkesat e menaxhuara nga domenet.
Caktimet, verifikimi i përgjithshëm, mbyllja dhe leximi i përgjithshëm
respektojnë të njëjtin kufi. Koordinimi klinik i P02.06 ruan rishikimin,
ndjekjen dhe eskalimin e vet.

### Lëvizja e përkohshme dhe transferimi i përhershëm

- Kërkesa e përkohshme përdor `EXAMINATION` ose `INTERNAL_SERVICE`. Burimi
  verifikohet ndaj vendosjes aktive. Marrja hap përgjegjësinë fizike.
  `ARRIVED` regjistron dhomën e planit efektiv. Përfundimi pas dorëzimit
  lë të hapur udhëtimin për kthim. Shtrati dhe rreshti i vendosjes Care
  mbeten të zënë për pacientin. Gjendja e vizitës ose ekzaminimit ka
  lifecycle të pavarur.
- Kthimi `TEMPORARY / RETURN` hap detyrë më vete. Pranuesi i shënuar i
  lëvizjes dalëse e krijon dhe konfirmon marrjen në dhomën ku e pranoi.
  Destinacioni verifikohet ndaj dhomës dhe shtratit fillestar. Caktimi,
  pranimi, marrja, nisja, arritja dhe dorëzimi kryhen përsëri. Vetëm
  përfundimi i kthimit lëshon përgjegjësinë fizike. Kthimi i anuluar para
  marrjes mund të zëvendësohet, duke ruajtur udhëtimin e hapur.
- `PERMANENT / CARE_RELOCATION` kërkon shtrat destinacioni kur vendosja
  fillestare ka shtrat. Dorëzimi është pranim operacional nga personi i
  nominuar. Një klinicist i autorizuar në destinacion me caktim Care dhe
  lejet ekzistuese ekzekuton veçmas `apply_transfer`. Operacioni delegon
  te trupi ekzistues i `move_encounter`, tani privat. Përplasja e shtratit
  ose ndryshimi i vendosjes së pritur lë në fuqi vendosjen origjinale
  dhe gjendjen `HANDED_OVER`. Koordinatori mund të regjistrojë eskalim
  dhe ta lërë rastin për zgjidhje të autorizuar. Përfundimi kërkon
  vendosjen e re të ruajtur. Ekipi klinik ndryshon përmes operacioneve
  ekzistuese të Care.
- Thirrja normale e `hospitalflow_care.move_encounter` kontrollon
  përgjegjësinë fizike të hapur pasi kyç episodin. Mbrojtja e P02.06
  pengon mbylljen me punë të hapur. Mbrojtja e re mbulon edhe intervalin
  ndërmjet përfundimit të daljes dhe përfundimit të kthimit.

### Vendime inxhinierike

- Sistemi pranon vetëm mënyra të konfiguruara aktivisht nga spitali.
  `WALKING_ASSISTANCE` nuk kërkon pajisje. `WHEELCHAIR`, `STRETCHER`
  dhe `BED_TRANSPORT` kërkojnë përkatësisht `WHEELCHAIR`, `STRETCHER`
  dhe `TRANSPORT_BED`. Zgjedhja i përket klinicistit të autorizuar.
  Përshtatshmëria mjekësore dhe eskorta presin protokolle të miratuara.
- Regjistri i ngushtë `equipment_refs` mban një referencë të qëndrueshme
  për spital. `active` është lifecycle operacional, `available` është
  deklarimi operacional dhe rezervimi kontrollohet nga një rresht aktiv
  i veçantë. Certifikimi teknik, inspektimi dhe historia e mirëmbajtjes
  i takojnë P02.10.03. Ndryshimi i llojit ose nxjerrja nga përdorimi
  me rezervim aktiv refuzohet.
- Koordinatori dhe punonjësi i transportit duhet të kenë caktim
  departamental aktiv në burim. Një punonjës mban një ofertë ose caktim
  efektiv të papërfunduar në spital. Kjo përfshin edhe intervalin
  ndërmjet dorëzimit dhe mbylljes administrative. Lirimi i pajisjes,
  ndryshimi i caktimit dhe anulimi i zakonshëm lejohen para marrjes.
- Çdo riplanifikim shton një version plani dhe mban rezervimin ekzistues
  të pajisjes. Pickup verifikon ID-në e planit efektiv dhe orarin.
  Destinacioni i kthimit fiksohet nga vendosja origjinale. Departamenti,
  reparti, dhoma dhe shtrati verifikohen me topologjinë aktuale.
- Rezervimi i shtratit nuk është pjesë e paketës. Shtrati rivlerësohet
  para nisjes dhe kur Care kryen transferimin. Dhoma me rezervim aktiv
  emergjence bllokon marrjen, nisjen dhe transferimin e vendosjes.
  Ky kontroll përdor rezervimin ekzistues të emergjencës. Regjistrimi i
  një arritjeje faktike dhe dorëzimi i saj mbeten të mundshëm kur një
  parakusht ndryshon gjatë lëvizjes.

## ERD

```mermaid
erDiagram
  HOSPITAL ||--o{ TRANSPORT_MODE : configures
  HOSPITAL ||--o{ EQUIPMENT_REF : owns
  PATIENT ||--o{ ENCOUNTER : has
  ENCOUNTER ||--o{ ENCOUNTER_LOCATION : allocates
  ENCOUNTER ||--o{ JOURNEY : scopes
  ENCOUNTER_LOCATION ||--o{ JOURNEY : pins
  SERVICE_REQUEST ||--o| TRANSPORT_REQUEST : extends
  WORKFLOW_TASK ||--o| TRANSPORT_REQUEST : executes
  WORKFLOW_TASK ||--o{ WORKFLOW_ASSIGNMENT : offers
  JOURNEY ||--|{ TRANSPORT_REQUEST : contains
  TRANSPORT_REQUEST o|--o{ TRANSPORT_REQUEST : precedes
  TRANSPORT_MODE ||--o{ TRANSPORT_REQUEST : selects
  TRANSPORT_REQUEST ||--|{ PLAN : versions
  PLAN ||--o{ STEP : proves
  PLAN ||--o{ PREREQUISITE_CHECK : evaluates
  ROOM ||--o{ PLAN : connects
  BED o|--o{ PLAN : targets
  TRANSPORT_REQUEST ||--o{ EQUIPMENT_RESERVATION : requires
  EQUIPMENT_REF ||--o{ EQUIPMENT_RESERVATION : holds
  ROOM ||--o| DESTINATION_POLICY : sets
  CLEANING_CATEGORY ||--o{ DESTINATION_POLICY : evaluates
  CLEANING_REQUEST o|--o{ PREREQUISITE_CHECK : evidences
```

Çdo udhëtim ka një dalje. Dalja mund të ketë disa tentativa historike
kthimi, me së shumti një kthim që nuk është anuluar. Çdo kërkesë ka
pikërisht një plan efektiv dhe një detyrë. Një pajisje dhe një kërkesë
mund të kenë shumë rezervime historike, me së shumti një aktiv për secilën.
Një rekord Care mund të përdoret si burim i disa udhëtimeve të planifikuara,
ndërsa indeksi i pjesshëm mban vetëm një udhëtim fizik aktiv për pacient
brenda spitalit.

## Fjalori fizik i të dhënave

Skema është `hospitalflow_transport`. Në tabelën më poshtë, `h` do të
thotë `hospital_id`, `r` do të thotë `request_id`, `e` do të thotë
`encounter_id`. Fushat ose kontekstet e shënuara me `?` janë nullable.
Identifikuesit janë `uuid`. Kohët janë `timestamptz(3)`, zakonisht me
`CURRENT_TIMESTAMP` si parazgjedhje për krijim. `version` është `integer`
jo negativ me vlerë fillestare 0. PK `id` përdor `gen_random_uuid()`.
Saktësia e plotë e DDL-së përfshin emrat e prodhuar të kufizimeve dhe
klauzolat e ekzekutimit. [Migrimi i 11-të](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql).

| Tabela | Kolonat dhe llojet |
| --- | --- |
| `modes` | `id` PK, `hospital_id`, `code mode_code`, `equipment_kind equipment_kind?`, `active boolean DEFAULT true`, `version`, `created_at` |
| `equipment_refs` | `id` PK, `hospital_id`, `reference varchar(96)`, `kind equipment_kind`, `active boolean DEFAULT true`, `available boolean`, `version`, `created_at` |
| `journeys` | `id` PK, `hospital_id`, `patient_id`, `encounter_id`, `allocated_location_id`, `taken_at?`, `released_at?`, `created_at` |
| `requests` | `request_id` PK, `hospital_id`, `patient_id`, `encounter_id`, `journey_id`, `task_id`, `mode_id`, `kind transport_kind`, `purpose purpose`, `return_of_id?`, `worker_staff_id?`, `applied_location_id?`, `phase phase DEFAULT REQUESTED`, `plan_revision integer DEFAULT 1`, `version`, `created_at` |
| `plans` | `id` PK, `hospital_id`, `request_id`, `revision integer`, `pickup_department_id`, `pickup_ward_id?`, `pickup_room_id`, `destination_department_id`, `destination_ward_id?`, `destination_room_id`, `destination_bed_id?`, `requested_at?`, `planned_by_staff_id`, `created_at` |
| `steps` | `id` PK, `hospital_id`, `request_id`, `plan_revision integer`, `phase phase`, `staff_id`, `recipient_staff_id?`, `recorded_at` |
| `equipment_reservations` | `id` PK, `hospital_id`, `request_id`, `equipment_id`, `reserved_by_staff_id`, `reserved_at`, `released_by_staff_id?`, `released_at?`, `reason release_reason?` |
| `destination_policies` | `room_id` PK, `hospital_id`, `cleaning_category_id`, `validity_seconds integer`, `effective_at`, `version` |
| `prerequisite_checks` | `id` PK, `hospital_id`, `request_id`, `plan_revision integer`, `checked_by_staff_id`, `policy_version integer?`, `satisfied boolean`, `cleaning_request_id?`, `checked_at` |

`mode_code` dhe `equipment_kind` kanë vlerat e katalogut më sipër.
`transport_kind` ka `TEMPORARY` dhe `PERMANENT`. `purpose` ka
`EXAMINATION`, `INTERNAL_SERVICE`, `CARE_RELOCATION` dhe `RETURN`.
`phase` ka `REQUESTED`, `PICKUP_CONFIRMED`, `IN_TRANSIT`, `ARRIVED`,
`HANDOVER_PENDING`, `HANDED_OVER`, `COMPLETED` dhe `CANCELLED`.
`release_reason` ka `RELEASED`, `CANCELLED` dhe `COMPLETED`.

### Çelësat dhe kufizimet

| Tabela | FK dhe UNIQUE përveç PK-së | CHECK dhe rregullat e pandryshueshmërisë |
| --- | --- | --- |
| `modes` | FK `h → hospitals.id`. UQ `(h,id)`, `(h,code)`. | Përputhje ekzakte mënyrë–pajisje. Përditësohen vetëm `active` dhe versioni. |
| `equipment_refs` | FK `h → hospitals.id`. UQ `(h,id)`, `(h,reference)`. | Referencë ASCII e kontrolluar, `active OR NOT available`. Përditësohen vetëm statuset dhe versioni. |
| `journeys` | FK `(h,patient_id,e) → encounters(h,patient_id,id)`, `(h,e,allocated_location_id) → encounter_locations(h,e,id)`. UQ `(h,patient_id,e,id)`. | `released_at` kërkon `taken_at` dhe vjen pas tij ose njëkohësisht. Kalime të njëhershme në marrje dhe lirim. |
| `requests` | FK `(h,patient_id,e,r) → service_requests(h,patient_id,e,id)`, `(h,r,task_id) → tasks(h,r,id)`, `(h,patient_id,e,journey_id) → journeys(h,patient_id,e,id)`, `(h,journey_id,return_of_id) → requests(h,journey_id,r)`, `(h,mode_id) → modes(h,id)`, `(h,worker_staff_id) → staff(h,id)`, `(h,e,applied_location_id) → encounter_locations(h,e,id)`, `(h,r,plan_revision) → plans(h,r,revision)` e shtyrë deri në commit. UQ `task_id`, `applied_location_id`, `(h,r)`, `(h,journey_id,r)`. | `RETURN` kërkon referencë ndaj një kërkese tjetër. `PERMANENT` barasvlen me `CARE_RELOCATION`. Vendosja e aplikuar u takon vetëm transferimeve të dorëzuara ose të përfunduara. Versioni rritet me një dhe tranzicionet kërkojnë evidencën përkatëse. |
| `plans` | FK `(h,r) → requests(h,r)`. Të dy skajet lidhin departamentin `(h,id)`, repartin `(h,department_id,id)` dhe dhomën `(h,id)`. FK `(h,destination_room_id,destination_bed_id) → beds(h,room_id,id)`, `(h,planned_by_staff_id) → staff(h,id)`. UQ `(h,r,revision)`. | Revision pozitiv, dhoma të ndryshme, kohë e fundme kur jepet. Rreshta vetëm për shtim. |
| `steps` | FK `(h,r,plan_revision) → plans(h,r,revision)`. Aktori dhe pranuesi lidhen me `staff(h,id)`. UQ `(h,r,phase)`. | Pa fazë `REQUESTED`, pranues vetëm në `HANDOVER_PENDING`, aktori dhe pranuesi të ndryshëm. Rreshta vetëm për shtim. |
| `equipment_reservations` | FK `(h,r) → requests(h,r)`, `(h,equipment_id) → equipment_refs(h,id)`, aktorët `→ staff(h,id)`. | Koha, aktori dhe arsyeja e lirimit plotësohen së bashku. Lirimi në ose pas rezervimit dhe vetëm një herë. |
| `destination_policies` | FK `(h,room_id) → rooms(h,id)`, `(h,cleaning_category_id) → cleaning.categories(h,id)`. | Afat pozitiv. Versioni dhe koha efektive përditësohen me konfigurim. |
| `prerequisite_checks` | FK `(h,r,plan_revision) → plans(h,r,revision)`, `(h,checked_by_staff_id) → staff(h,id)`, `(h,cleaning_request_id) → cleaning.request_details(h,r)`. | Pa politikë evidenca është bosh. Me politikë dhe rezultat të plotësuar kërkohet evidencë. Rezultati negativ nuk lidh një provë pozitive. Rreshta vetëm për shtim. |

FK-të përdorin `RESTRICT` për përditësim dhe fshirje. Dy çelësat e rinj
unikë në Care dhe Workflow mbajnë kontekstin e FK-ve `(h,e,id)` dhe
`(h,patient_id,e,id)`. Fshirja dhe `TRUNCATE` refuzohen nga mbrojtjet
e historikut. Prisma modelon nëntë tabelat, enum-et, çelësat dhe indekset
e zakonshme. Kufizimi i shtyrë, check-et, trigger-at, indekset e pjesshme
dhe autorizimi përcaktohen në SQL.

| Indeksi SQL i shprehur | Kolonat dhe predikati |
| --- | --- |
| `transport_one_physical_journey` | unik `(h,patient_id)`, `taken_at IS NOT NULL AND released_at IS NULL` |
| `transport_one_root_leg` | unik `(journey_id)`, `return_of_id IS NULL` |
| `transport_one_effective_return` | unik `(return_of_id)`, kthim jo i anuluar |
| `transport_one_open_worker` | unik `(h,worker_staff_id)`, punonjës i caktuar dhe kërkesë joterminale |
| `transport_one_equipment_holder` | unik `(h,equipment_id)`, `released_at IS NULL` |
| `transport_one_active_equipment` | unik `(h,r)`, `released_at IS NULL` |
| `transport_journey_encounter_idx` | `(h,e)` |
| `transport_checks_history_idx` | `(h,r,checked_at)` |

Indekset unike të pjesshme mbrojnë gjendjen edhe kur transaksione të
ndryshme kalojnë një kontroll paraprak paralelisht.
[PostgreSQL 18 — Partial indexes](https://www.postgresql.org/docs/18/indexes-partial.html).

## Cikli dhe transaksionet e komandave

`ASSIGNED` dhe `ACCEPTED` mbeten gjendje të detyrës Workflow. `HANDED_OVER`
është konfirmimi i dorëzimit nga personi pritës. Çdo komandë mutacioni ka
një çelës retry UUID. Kur tabela ka version, komanda pranon versionin e
pritur. Versioni 0 në konfigurim përdoret si pikënisje për krijim.

| Komanda | Aktori dhe kushti para ekzekutimit | Rezultati | Ngjarja e transportit |
| --- | --- | --- | --- |
| `configure_mode` | Admin i spitalit. Mënyrë e katalogut dhe versioni aktual. Çaktivizimi kërkon që mënyra të jetë jashtë lëvizjeve aktive. | Katalog lokal. | `config.mode` |
| `configure_equipment` | Admin. Referencë dhe lloj i qëndrueshëm. Statusi i ri respekton rezervimet. | Referencë e deklaruar me status operacional. | `config.equipment` |
| `configure_destination` | Admin. Dhomë aktive dhe kategori lokale `ROOM_CLEANING`, kohë vlefshmërie pozitive. | Politikë me version dhe kufi kohor. | `config.destination` |
| `create_request` | Klinicist me caktim Care në burim për episod dhe vendosje aktive, mënyrë aktive dhe plan i vlefshëm. | Kërkesë `OPEN`, transport `REQUESTED`, detyrë `PENDING`, plan 1. | `request.created` |
| `reschedule` | Koordinator në burim. `REQUESTED`. Destinacion dhe orar i vlefshëm. | Plan pasardhës, rezervimi ruhet. | `request.rescheduled` |
| `assign_task` | Koordinator në burim. `REQUESTED`. Punonjës aktiv në të njëjtin departament, i lirë. | Detyrë `ASSIGNED`, ofertë e gjurmueshme. | `task.assigned` |
| `respond_assignment` | Punonjësi i ofertës aktive. `REQUESTED`. Caktim ende i vlefshëm. | `ACCEPTED` ose kthim në `PENDING` pas refuzimit. | `task.accepted` ose `task.declined` |
| `reserve_equipment`, `release_equipment` | Koordinator në burim. `REQUESTED`, rezervim aktual ose pajisje aktive, lokale, e disponueshme e kategorisë së mënyrës. | Rezervim ekskluziv ose lirim i shënuar. | `equipment.reserved`, `equipment.released` |
| `evaluate_destination` | Koordinator në burim, plan efektiv dhe transport i hapur. | Rresht evidence pozitiv ose negativ. Faza ruhet. | `prerequisite.evaluated` |
| `confirm_pickup` | Klinicist me caktim Care në burim ose pranuesi i daljes për kthim. Ofertë e pranuar, plan efektiv, orar i arritur, topologji, pajisje dhe parakushte të vlefshme. | `PICKUP_CONFIRMED`, aktor dhe kohë, përgjegjësi fizike aktive. | `pickup.confirmed` |
| `start_transport` | Punonjësi i caktuar dhe i pranuar. `PICKUP_CONFIRMED`, udhëtim aktiv. Pajisjet dhe parakushtet rishikohen. | `IN_TRANSIT`, detyrë `IN_PROGRESS`. | `movement.started` |
| `confirm_arrival` | Punonjësi i pranuar. `IN_TRANSIT`, kërkohet dhoma dhe ID-ja e planit efektiv. | `ARRIVED`, koha dhe aktori. | `destination.arrived` |
| `submit_handover` | Punonjësi i pranuar. `ARRIVED`. Person pritës aktiv i autorizuar në destinacion. | `HANDOVER_PENDING` me personin e nominuar. | `handover.submitted` |
| `confirm_handover` | Personi i nominuar me lidhje departamentale aktuale dhe leje. Referencë ekzakte ndaj dorëzimit të hapur. | `HANDED_OVER` me aktor pritës të verifikuar. | `handover.confirmed` |
| `apply_transfer` | Klinicist me caktim Care në destinacion. `PERMANENT`, `HANDED_OVER`, vendosja e pritur dhe kontrollet e destinacionit. | Kujdestaria fizike ruhet deri në mbyllje. Care lëshon dhe vendos shtratin atomikisht. | `location.transferred` dhe auditi i Care |
| `finish_transport` | Koordinator në burim. `HANDED_OVER`, transferim i aplikuar kur kërkohet dhe pa detyra të bllokuara ose eskalime të hapura. | `COMPLETED` në domen dhe workflow. Liron pajisjen, liron udhëtimin kur është kthim ose transferim. | `request.completed` dhe lirim kur aplikohet |
| `finish_transport` me anulim | Koordinator në burim. Vetëm `REQUESTED`, pa eskalim të pazgjidhur sipas workflow-t. | `CANCELLED`, anulim i ofertës, lirim pajisjeje. Udhëtimi mbetet aktiv për një kthim të anuluar. | `request.cancelled` dhe lirim kur aplikohet |
| `create_return` | Pranuesi i daljes së përkohshme të përfunduar. Përgjegjësi fizike ende e hapur, vendosje Care e njëjtë. | Kërkesë e veçantë `RETURN` me detyrë të pavarur dhe lidhje te dalja. | `return.created` |
| `escalate`, `resolve_escalation` | Punonjësi i pranuar ose koordinatori raporton. Koordinatori zgjidh eskalimin e detyrës përkatëse. | Eskalim Workflow, historik dhe version. Faza fizike ruhet. | `condition.escalated`, `condition.resolved` |

Operacionet e leximit janë `work_queue`, `history`, `plan_history`,
`equipment` dhe `mode_catalog`. Faqet kufizohen në 100 rezultate kur
pranojnë madhësi faqeje. Shkrimet refuzojnë kontekstin e gabuar me
`42501`, gjendjen e papajtueshme me `23514`, versionin e vjetruar me
`40001` dhe konfliktin e unikësisë me `23505`. Shkrimet dhe gjurmët e
tentativës së refuzuar kthehen mbrapsht në të njëjtin transaksion.

### Evidenca e destinacionit

Politika lokale përcakton një kategori `ROOM_CLEANING` për dhomën dhe
kohëzgjatjen e vlefshmërisë në sekonda. Koha më e hershme e pranueshme
është maksimumi i `effective_at` dhe kohës së vlerësimit minus afati. Për
kategorinë aktive merret vendimi më i fundit i verifikimit për dhomën,
departamentin dhe revisionin aktual të checklistës brenda kësaj dritareje.
Suksesi kërkon verifikim `APPROVED`, kërkesë dhe detyrë `COMPLETED).
Verifikimi negativ më i ri, publikimi i revisionit, çaktivizimi i
kategorisë ose konfigurimi i ri e bëjnë provën e vjetër të papërshtatshme.
ID-ja merret nga databaza. Klienti nuk zgjedh provën.

Rezultati pozitiv vlen për parakushtin e konfiguruar. Pa politikë,
rreshti shënon vetëm mungesën e këtij parakushti. Pranuesi ende
konfirmon dorëzimin dhe Care ende kontrollon vendosjen e përhershme.
Gatishmëria klinike, pastërtia fizike, përgatitja teknike e pajisjes dhe
evidenca e ambulancës kanë kontrata të veçanta. Kur kërkohet ruajtja e
rezultatit negativ përdoret `evaluate_destination`. Kontrolli i dështuar
brenda komandës së marrjes, nisjes ose transferimit kthehet mbrapsht me
mutacionin e refuzuar.

### IAM dhe projeksionet

Katalogu shton 23 leje dhe 42 lidhje role–leje në 6 role ekzistuese.
Numri i roleve mbetet 23. Pas migrimit katalogu ka 182 leje dhe 437
lidhje. Në matricë, të gjitha lejet kanë prefiksin `transport.`.

| Roli | Lejet |
| --- | --- |
| `HOSPITAL_ADMIN` | `mode.manage`, `equipment.manage`, `equipment.read`, `readiness.manage` |
| `TRANSPORT_COORDINATOR` | `request.read`, `history.read`, `task.assign`, `request.reschedule`, `request.cancel`, `task.complete`, `equipment.reserve`, `equipment.read`, `readiness.evaluate`, `escalation.manage` |
| `TRANSPORT_STAFF` | `request.read`, `history.read`, `task.accept`, `task.execute`, `destination.arrive`, `handover.submit`, `escalation.report` |
| `DOCTOR`, `NURSE`, `HEAD_NURSE` | Për secilin `request.create`, `patient.pickup`, `handover.confirm`, `care.transfer`, `return.create`, `request.read`, `history.read` |

| Konteksti | Kufiri i autorizimit |
| --- | --- |
| Çdo thirrje | UUID i verifikuar në transaksionin NestJS, profil, spital, anëtarësim dhe staf aktiv dhe leje efektive sipas rolit |
| Origjinatori dhe marrja në burim | Departamenti i vendosjes, caktimi Care dhe `encounter.read.assigned`. Marrja për kthim kërkon konfirmimin paraprak të vetë pranuesit. |
| Koordinatori | Departamenti i burimit të planit. Katalogu i referencave të pajisjeve ka kufi spitalor. |
| Punonjësi | Ofertë e vetja për përgjigje. Për punë fizike kërkohet caktim i pranuar dhe kontekst departamental aktiv. Projeksioni i radhës jep kod rekord vetëm për caktimin aktiv të pranuar. |
| Pritësi | Nominuar në dorëzim dhe aktualisht i autorizuar në departamentin pritës. Leja për transport nuk zgjeron leximin e Care. |
| Transferimi Care | Klinicist i caktuar në Care dhe anëtar në departamentin e destinacionit, `encounter.location.manage` dhe `bed.assignment.manage` kur ka shtretër. |
| Historiku | I njëjti kontekst i kërkesës dhe `history.read`. Pas mbylljes mbeten gjurmët e planeve dhe ngjarjeve për subjektet ende me autorizim. |
| Admin, pacient dhe role teknike | Admini konfiguron vetëm katalogë dhe politikë. Pacienti dhe rolet teknike nuk marrin leje transporti. |

Kërkesat që shfaqen në radhë japin ID të punës dhe planit, fazat,
mënyrën, qëllimin e kontrolluar, dhomat, shtratin përkatës, orarin dhe
lidhjen e kthimit ose dorëzimit. Kodi i rekordit të pacientit shfaqet
vetëm për punonjësin e vet të pranuar. Diagnozat, shënimet, terapitë,
evidenca paraspitalore dhe dokumentacioni klinik mbeten pas kufirit Care.

| Tabelat | Politika | Roli SQL i aplikacionit |
| --- | --- | --- |
| Të nëntë tabelat e transportit | RLS aktiv, `transport_runtime_deny` kufizuese, `USING (false)` dhe `WITH CHECK (false)` | Pa privilegje tabele. Hyrje me funksione me leje të shprehura. |
| Kërkesat, detyrat dhe caktimet Workflow | RLS ekzistuese me evaluatorë që përjashtojnë rreshtat e administruar nga transporti dhe pastrimi modern | Projeksione të autorizuara të domeneve për këta rreshta. |
| Audit, outbox dhe idempotencë Workflow | Kufijtë e mëparshëm dhe rregulli i zgjeruar për ngjarjet `transport.config.*` | Pa përditësim direkt. |

| Roli i databazës | Privilegjet |
| --- | --- |
| Pronari ekzistues i migrimeve | Zotëron skemën dhe funksionet. Aplikon DDL dhe rregullat. |
| `hospitalflow_runtime` | `USAGE` në skemë dhe në enum-et e parametrave publikë. `EXECUTE` në 25 hyrjet publike të katalogut. Pa `SELECT`, `INSERT`, `UPDATE`, `DELETE` dhe `TRUNCATE` mbi tabelat e reja. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Pa hyrje në API ose në skemën e transportit. |
| Rolet e testimit | Sesione jopronare dhe pa `BYPASSRLS` për provat e privilegjeve. Pronari përdoret për katalogun, migrimet dhe fixture-t sintetike. |

Çdo hyrje `SECURITY DEFINER` cakton `search_path = pg_catalog, pg_temp`,
kualifikon objektet dhe kufizon `EXECUTE`. Funksionet e brendshme dhe
`move_encounter_internal` mbeten private. Identiteti i aplikacionit
vjen përmes `DatabaseService.transactionAs` pas verifikimit nga
backend-i. Kredenciali i rolit runtime është kufi besimi i backend-it.
[PostgreSQL 18 — Row security policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

### Kyçja, idempotenca dhe ngjarjet

Rrjedha e shkrimit kyç episodin Care, pastaj kërkesën Workflow dhe
rreshtin e transportit. Aktori, roli, caktimi departamental, topologjia
dhe politika rilexohen sipas komandës. Caktimi efektiv mbrohet nga
kyçja e kërkesës dhe indekset e Workflow dhe Transport. Rezervimi kyç
referencën e pajisjes dhe rrit versionin e saj. Lirimi ruan rreshtin e
rezervimit me aktor, arsye dhe kohë. Transferimi përdor renditjen e
shtretërve sipas ID-së dhe indeksin ekzistues `encounter_location_one_active_bed`.
Hapja e kërkesës, marrja dhe lëshimi fizik përditësojnë edhe rreshtin Care
të episodit për të detyruar rifreskimin e snapshot-eve më të vjetra.
Politika, kategoria dhe checklistat lexohen me kyçje të përbashkët kur
ekzistojnë. Rivlerësimi bëhet në transaksionin e përdorimit.
[PostgreSQL 18 — Explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html).

`hospitalflow_workflow.claim` dhe `retain_result` përdorin spital,
subjekt të verifikuar, operacion, çelës dhe hash të argumenteve. Përsëritja
e autorizuar kthen të njëjtin rezultat. Ndryshimi i payload-it nën të
njëjtin çelës refuzohet. Autoriteti kontrollohet përpara kthimit të
rezultatit. Konflikti i versionit kërkon rilexim të gjendjes dhe vendim
të ri të klientit. Nuk përdoret retry pa kufi brenda databazës.

Çdo ngjarje `transport.*` ruan spitalin, aktorin e verifikuar, kërkesën
kur aplikohet, burimin dhe metadata operative. Koha, identifikuesit e
planeve dhe hapat janë gjithashtu në rreshtat e pandryshueshëm.
Outbox v1 shkruhet në transaksion me `requestId` kur ka kërkesë dhe
`resourceId`. Emri i ngjarjes është `event_type`. Për ditarin dhe
outbox-in përdoret identifikuesi i njëjtë i ngjarjes. Outbox-i nuk
përmban kodin e rekordit të pacientit ose përshkrim klinik. `published_at`
mbetet bosh derisa një integrim i autorizuar ta trajtojë.

## Gjurmueshmëria TR-01–TR-12

Kolona e provës i referohet suite-s PostgreSQL të paketës. Për të gjitha
rastet, backend-i duhet të ekspozojë vetëm komandën dhe projeksionin e
autorizuar në një transaksion me identitet. Rrjedhat mobile, konfirmimi
fizik dhe përdorimi i roleve nga persona realë mbeten pas kësaj baze.
[Testet e transportit](../../backend/test/database/transport.db-spec.ts).

| ID dhe rasti | Entitetet dhe komanda | Autorizimi dhe kriteri i pranimit | Prova e automatizuar dhe kontrata e ardhshme |
| --- | --- | --- | --- |
| TR-01 — Krijimi i kërkesës | Workflow, `requests`, `journeys`, `plans`, `create_request` | Klinicist me caktim Care në burim. Pacient dhe episod aktivë të përputhur, detyrë e vetme, retry stabil. | Krijim, payload që përplaset, rikontroll i profilit dhe rollback. Formular me kontekst Care. |
| TR-02 — Përcaktimi i marrjes | `plans`, `encounter_locations`, `create_request`, `confirm_pickup` | Origjinatori ka caktim Care. Dhoma përputhet me vendosjen. Kthimi niset nga dhoma e konfirmuar nga pranuesi. | Vendosje e papërputhur, burim ndërspitalor, histori dhe provë kthimi. Vërtetim fizik i planifikuar. |
| TR-03 — Përcaktimi i destinacionit | `plans`, Org, `destination_policies`, `reschedule` | Dhomë aktive në të njëjtin spital, hierarki aktive dhe shtrat i lidhur kur kërkohet. | Destinacion i huaj, prind joaktiv dhe konkurrentë për shtrat. Laboratori dhe radiologjia zotërojnë përzgjedhjen e tyre. |
| TR-04 — Pajisja e kërkuar | `modes`, `equipment_refs`, `equipment_reservations`, `reserve_equipment`, `release_equipment` | Admini konfiguron dhe koordinatori rezervon. Kategori e përshtatshme, një rezervim aktiv dhe lirim vetëm kur lejohet. | Kategori/status i gabuar, përplasje ndërspitalore dhe konkurruese, histori lirimi. Kontrata me regjistrin P02.10.03. |
| TR-05 — Caktimi | `requests`, `task_assignments`, `assign_task` | Koordinator dhe staf aktiv i burimit. Një përgjegjësi aktive për punonjës. | Caktim garues, zëvendësim, staf joaktiv dhe anëtarësim i revokuar. Radha operative. |
| TR-06 — Pranimi | `task_assignments`, `respond_assignment` | Vetëm punonjësi i ofertës aktuale, me versionin aktual. Pranimi dhe refuzimi mbeten zgjedhje të veçanta. | Dy pranime paralele dhe refuzim i ofertës së zëvendësuar. Veprim i qartë nga radha. |
| TR-07 — Konfirmimi i marrjes | `journeys`, `steps`, `confirm_pickup` | Burimi klinik ose pranuesi i daljes për kthim. Detyrë e pranuar, pajisje dhe plan i vlefshëm. | Refuzim pa pranim, pajisje ose evidencë. Pacient i njëjtë me dy episode dhe garë ndaj anulimit. Vërtetim fizik i miratuar më vonë. |
| TR-08 — Nisja | `steps`, `tasks`, `start_transport` | Punonjësi i pranuar dhe marrja e ruajtur. Pajisjet dhe destinacioni rivlerësohen. | Pa marrje nisja bllokohet. Me marrje fazat kalojnë në `IN_TRANSIT` dhe `IN_PROGRESS`. Navigimi dhe gjurmimi mbeten të shtyra. |
| TR-09 — Arritja | `steps`, `plans`, `confirm_arrival` | Punonjësi i pranuar verifikon dhomën dhe planin efektiv gjatë lëvizjes. | Arritje e gabuar e refuzuar, evidencë e pavlefshme pas nisjes dhe vizitë e pandryshuar. Provë nga Laboratori ose Radiologjia më vonë. |
| TR-10 — Dorëzimi | `steps`, `submit_handover`, `confirm_handover`, `apply_transfer`, `create_return` | Punonjësi paraqet, pranuesi i nominuar konfirmon. Autoriteti Care kontrollohet veçmas. | Konfirmim paralel, aktor i gabuar, privatësi, kthim dhe transferta garuese. Ndërfaqe e ndarë e dy aktorëve. |
| TR-11 — Anulimi dhe riplanifikimi | `plans`, `requests`, `equipment_reservations`, `reschedule`, `finish_transport`, `escalate` | Koordinator i burimit. Anulim i zakonshëm para marrjes. Eskalim me përgjegjësi të ruajtur më pas. | Riplanifikim garues, version i vjetër, rezervim i ruajtur, anulim garues dhe bllokim pas marrjes. Zgjidhje përjashtimore ende e shtyrë. |
| TR-12 — Historiku | Plane, hapa, workflow events dhe outbox, `history`, `plan_history`, `work_queue` | Leje dhe kontekst aktual, madhësi e kufizuar dhe fusha minimale. | Planet historike, mohim i tenant-it tjetër, kufijtë RLS, rollback dhe aktor i verifikuar. Ndërfaqe historie dhe abonim i autorizuar. |

## Kontratat e integrimit

Ngjarjet e transportit janë version 1. Abonentët e ardhshëm duhet të
përdorin ID-në e outbox-it për deduplikim, të verifikojnë spitalin dhe të
lexojnë gjendjen aktuale nga një projeksion i autorizuar. Kur një hap
dështon, ai ruan kufijtë e transaksionit dhe rezultatet e fazës tashmë të
konfirmuar.

| Domeni dhe gjendja | Burim dhe destinacion | Autoritet dhe minimizim | Transaksioni, ngjarja dhe idempotenca | Dështimi dhe pjesët e shtyra |
| --- | --- | --- | --- | --- |
| Care — i zbatuar | `encounters` dhe `encounter_locations` → plan, udhëtim dhe `applied_location_id` | Caktim aktual Care, leje vendosjeje dhe shtrati. Vetëm ID dhe gjendja operative. | `apply_transfer` kyç episodin dhe përdor komandën e vjetër, auditin e Care dhe `transport.location.transferred` me çelës retry. | Konflikti mban shtratin origjinal dhe eskalimi mban përgjegjësinë. Ndryshimi i ekipit kryhet nga Care. |
| Infermieria — porta ekziston | Stafi i burimit ose i destinacionit → `steps` | `NURSE` ose `HEAD_NURSE` me kontekst të përshtatshëm. Pritësi sheh vetëm kërkesën e nominuar dhe planin. | Konfirmimi, audit dhe outbox në të njëjtin transaksion. `pickup.confirmed`, `handover.confirmed`, çelës retry për secilin. | Stafi i çaktivizuar ose i palidhur refuzohet. UX dhe verifikimi fizik janë të shtyrë. |
| Koordinimi mjekësor — porta ekziston | Mjek i caktuar Care → krijim, marrje ose pranim dhe transferim sipas kontekstit | Lejet e transportit dhe rolet e Care, me hyrje të kufizuara në episod. | Komandat e thirrura nga backend-i dhe ngjarjet `request.created` ose `location.transferred`, me idempotencë të përbashkët. | Rishikimet dhe përgjigjet klinike qëndrojnë në P02.06. Vendimet klinike dërgohen nga aktor i autorizuar. |
| Pastrimi — i zbatuar | Kategoria, checklista dhe verifikimi P02.10.01 → `destination_policies` dhe `prerequisite_checks` | Admin për konfigurim dhe aktor kontekstual për kontroll. Referencë e brendshme ndaj provës, pa checklista të plota në radhë. | Përdor revizionin dhe politikën efektive nën kyçje. `prerequisite.evaluated`, çelës retry në vlerësim eksplicit. | Mohim për provë të vjetruar, të gabuar ose të refuzuar. Pragjet reale dhe standardet mbeten për miratim. |
| Përgatitja e emergjencës — kontroll lokal | `hospitalflow_emergency.room_reservations` → kontrolli i destinacionit | Lexim i brendshëm i gjendjes së rezervimit për dhomën e spitalit të njëjtë. Asnjë e dhënë misioni në projeksion. | Kontroll në marrje, nisje dhe transferim. Ngjarjet e rezervimit dhe retry mbeten te P02.09. | Rezervimi aktiv bllokon veprimin e portës. Transporti nuk mban rezervim të vet dhome. Koordinimi operacional ndërmjet ekipeve mbetet i shtyrë. |
| Workflow — i zbatuar | `service_requests`, `tasks`, `task_assignments`, eskalime → `requests` dhe `steps` | Engine përdor aktorët ekzistues me lejet e domenit. Leximi bëhet nga projeksioni përkatës. | Shkrim, version, idempotencë, audit dhe outbox në një transaksion. Mbyllja respekton bllokimet e workflow-t. | Anulimi ose përfundimi i përgjithshëm refuzohet. Varësitë ndërmjet domeneve të ardhshme kërkojnë kontratë të miratuar. |
| Mirëmbajtja dhe pajisjet P02.10.03 — e planifikuar | `equipment_refs(h,id)` → lidhje e ardhshme `(hospital_id,asset_id)` unike në regjistrin autoritativ të aseteve | Teknikët menaxhojnë asetet dhe inspektimet sipas lejeve të paketës. Transporti lexon identitetin ortak, disponueshmërinë operative dhe rezervimin aktiv. | Kontrata e ardhshme duhet të kyçë të njëjtën pajisje në rezervim dhe nxjerrje nga përdorimi. Ngjarjet e propozuara për status dhe inspektim duhen versionuar. Retry sipas kontratës spital–aktor–operacion–çelës të Workflow. | Lidhja duhet të ruajë referencat historike dhe të refuzojë konfliktet e rezervimit. Kthimi në shërbim varet nga inspektimi i autorizuar. Pa regjistër paralel dhe pa migrim të P02.10.03 në këtë paketë. |
| Laboratori P02.10.04 — e planifikuar | Urdhër laboratori i autorizuar → plan i përkohshëm `INTERNAL_SERVICE` ose `EXAMINATION` dhe kthim | Urdhri duhet të lidhet me episodin dhe aktorin Care, me vetëm ID të planit dhe dhomës. | Komanda transporti ruan kërkesën. Integrimi i propozuar lidh arritjen dhe aprovimin laboratorik me ID ngjarjeje dhe çelës unik. | Dështimi i transportit ruan urdhrin. Dëshmia e marrjes së mostrës, statusi i analizës dhe kontrata e lidhjes mbeten të shtyra. |
| Radiologjia P02.10.05 — e planifikuar | Kërkesë dhe ekzaminim i planifikuar → plan `EXAMINATION`, arritje dhe kthim | Originator Care, destinacion i verifikuar dhe leje për orarin. Asnjë diagnozë ose të dhënë imazherie në transport. | Kërkesë dhe kthim të deduplikuar me ID referuese. Ardhja mund të merret nga `destination.arrived`. Komanda radiologjike duhet ta ruajë rezultatin në transaksionin e vet. | Gjendja e ekzaminimit mbetet e pavarur dhe gatishmëria e aparatit kërkon kontratën P02.10.03. Procedura, evidenca e ekzaminimit dhe kërkesat e aparatit ende të shtyra. |

## Regjistri i punës së mbetur

Regjistrat ekzistues në dokumentet e Care, koordinimit, vizitave,
ambulancës, emergjencës, pastrimit dhe roadmap-it mbeten referencat
autoritare për kërkesat e tyre.
[Kontratat ekzistuese të pastrimit](cleaning-compatibility.md),
[arkitektura e deritanishme](overview.md).

| Gjendja | Kërkesa ose kufiri |
| --- | --- |
| E zbatuar | Identiteti i spitalit dhe episodit, transporti i përkohshëm, kërkesa e kthimit, dorëzimi i nominuar, transferimi Care, rezervimet, autorizimi dhe provat e transaksionit. |
| E zbatuar pjesërisht | Kontrolle të përgatitjes administrative dhe evidencë nga verifikimi i pastrimit. Eskalimi ruan përgjegjësinë dhe bllokon mbylljen. |
| E shtyrë | Miratimi i politikave fizike të dhomave, afatet operative të pastrimit, rezervimi paraprak i shtratit, marrëveshjet rreth disponueshmërisë me emergjencën. |
| E bllokuar nga miratimi i domenit | Protokollet klinike, kriteret e përshtatshmërisë, eskorta, ndryshimi i mënyrës ose i destinacionit gjatë lëvizjes, zëvendësimi i përgjegjësit pas marrjes dhe zgjidhja e jashtëzakonshme e përgjegjësisë. |
| E shtyrë | Identifikimi fizik i pajisjes, inspektimi, mirëmbajtja, integrimi i aseteve, verifikimi fizik i marrjes ose arritjes, navigimi i brendshëm, integrimet e laboratorit dhe radiologjisë, ndërfaqja mobile, sinkronizimi offline dhe dërgimi real i njoftimeve. |
| E patestuar në terren | Identitet zyrtar i pacientit, lëvizje reale, kontroll fizik i pajisjes, dorëzim klinik dhe rregulla spitalore operative. Provat teknike përdorin të dhëna sintetike. |

Paketa pasuese e rekomanduar është P02.10.03 pas miratimit të pronësisë së
aseteve, lidhjes së vetme të identitetit, kontratës së kyçjes me rezervimet
dhe politikave të nxjerrjes e rikthimit në përdorim.

## Skedarët e paketës

| Ndryshimi | Skedarët |
| --- | --- |
| Krijuar | [Migrimi SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql), [suita e transportit](../../backend/test/database/transport.db-spec.ts) dhe ky dokument. |
| Përditësuar | [Modeli Prisma](../../backend/prisma/schema.prisma), [regjistri i migrimeve](../../backend/prisma/migrations/README.md), [indeksi i arkitekturës](overview.md) dhe [miratimi në AGENTS.md](../../AGENTS.md). |
| Përditësuar | `backend/test/database/postgres-fixture.ts` për fazën inkrementale nga pastrimi dhe emrin e izoluar të testit. |
| Përditësuar | `hospital.db-spec.ts`, `care.db-spec.ts`, `workflow.db-spec.ts`, `coordination.db-spec.ts`, `appointment.db-spec.ts`, `ambulance.db-spec.ts`, `emergency.db-spec.ts`, `cleaning.db-spec.ts` për praninë e migrimit të 11-të dhe numrat e katalogut. Suita e emergjencës ka edhe një provë të re të portës së marrjes. |

## Historiku dhe checksum-et

Testi inkremental instalon dhjetë migrimet, përfundon një kërkesë
sintetike me verifikim pastrimi, aplikon migrimin e 11-të dhe përsërit
`migrate deploy`. Krahason emrin dhe checksum-in e çdo migrimi në
`hospitalflow_meta._prisma_migrations` me SHA-256 të skedarit.
Dhjetë vlerat e mëparshme u krahasuan edhe me raportin P02.10.01.
[Raporti i pastrimit](cleaning-and-hygiene.md).

| Migrimi | SHA-256 |
| --- | --- |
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
| `20261202110000_create_internal_patient_transport` | `4f3ba9f556c4b0c38776817453fa99b86cc16d961e4c7fff78c4dc06a57b4cb2` |

Testet e vendosjes së pastër, inkrementale dhe të përsëritur përdorën vetëm
cluster-at e rinj PostgreSQL në `127.0.0.1`. Vendosja e pastër verifikoi
hapësirën `hospitalflow_meta` dhe kufirin e skemave të menaxhuara.
Pamjet historike të fixture-ve përfshijnë Care, Workflow, vizitat,
ambulancën, emergjencën dhe pastrimin e verifikuar.

## Regjistri i validimit më 2 dhjetor 2026

Mjedisi përdori PostgreSQL 18.0, Node.js 24.22.1, npm 11.19.1, Prisma CLI,
Client dhe Adapter PG 7.10.1, `pg` 8.23.1 dhe Nest CLI 12.0.15.
Prisma Migrate mbetet autoritar për historinë e databazës.

| Komanda e ekzekutuar | Kodi | Rezultati |
| --- | --- | --- |
| `npm.cmd run build` | 0 | Gjenerimi i Prisma Client në `prebuild` dhe build-i NestJS kaluan. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh kaloi. |
| `npm.cmd test` | 0 | 20 unit në 3 skedarë. Vitest 1,96 s gjithsej, 0,402 s faza e testeve. |
| `npm.cmd run test:e2e` | 0 | 5 E2E në 1 skedar. Vitest 3,11 s gjithsej, 1,81 s faza e testeve. |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>` | 0 | 261 teste PostgreSQL në 11 skedarë. 235 ekzistuese dhe 26 të reja. |
| `npm.cmd run prisma:validate` | 0 | Modeli me 11 hapësira të domenit u validua. |
| `npm.cmd run prisma:generate` | 0 | I thirrur nga prebuild dhe testet. Prisma Client 7.10.1 me nëntë modelet e reja. |
| `prisma migrate deploy` | 0 | Nga zero dhe përsëritje mbi cluster-in sintetik. 11 migrime të kryera. |
| `prisma migrate deploy --config <config-i-fixture>` pastaj `prisma migrate deploy` | 0 dhe 0 | Vendosja e 10 migrimeve, provë pastrimi, migrimi i 11-të dhe kontrolli i historikut. Vlerat SHA-256 të mëparshme përputhen. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Pa dallime në strukturat e modeluara. |
| Testet e katalogut dhe të roleve jo pronare | 0 | 117 tabela domeni, 23 role, 182 leje, 437 lidhje role–leje. 9 politika RLS kufizuese, 6 indekse unike të pjesshme dhe 25 hyrje runtime të verifikuara për skemën e re. |
| `npx.cmd --no-install tsc --noEmit` në backend dhe në mobile | 0 dhe 0 | Kontrolli TypeScript kaloi në të dy projektet. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-fund` | 0 dhe 0 | 131 paketa prodhimi në instalimin e izoluar. Rezolucionet e lockfile-it mbetën në përputhje me build-in. |
| Testi Node i paketës prodhuese në loopback | 0 | Importoi Prisma Client të gjeneruar dhe Adapter PG. Nest dha `/health` 200 dhe `/health/ready` 503 me port DB testimi të pambështetur. Shtatë varësitë e kontrolluara të zhvillimit mungonin në paketën runtime. |
| `npm.cmd audit --json` dhe `npm.cmd audit --omit=dev --json` | 0 dhe 0 | 0 gjetje në të dy auditimet. Baza e mëparshme kishte 0 gjetje dhe varësitë e repository-t ruajtën të njëjtat versione. |
| `git status --short --branch` dhe `git diff --check` | 0 dhe 0 | Degë `feature/hospitalflow-one-architecture`. Paralajmërime Git për LF/CRLF në `AGENTS.md` dhe skedarin mobil ekzistues. Kontrolli shtesë i whitespace për skedarët e paketës doli pa përputhje. |

### Kohët e PostgreSQL

Suita me 11 skedarë zgjati 252,91 s në kohë muri. Fixture i transportit
zgjati 55,182 s dhe përfshiu cluster-in, dy fazat e instalimit dhe
të dhënat sintetike. Fixture-t e emergjencës dhe pastrimit u matën me
55,636 s dhe 57,375 s. Kohët më poshtë janë shumat e trupave të testeve
sipas raportit JSON. Ato përfshijnë komandat e vendosjes së përsëritur
kur komanda është vetë pjesë e provës. Përsëritja në suitën e transportit
zgjati 1,573 s.

| Suita | Passed | Koha e trupave të testeve |
| --- | ---: | ---: |
| `ambulance.db-spec.ts` | 23 | 5,696 s |
| `appointment.db-spec.ts` | 23 | 2,826 s |
| `care.db-spec.ts` | 19 | 4,464 s |
| `cleaning.db-spec.ts` | 20 | 6,803 s |
| `coordination.db-spec.ts` | 18 | 4,150 s |
| `emergency.db-spec.ts` | 24 | 13,022 s |
| `hospital.db-spec.ts` | 23 | 6,633 s |
| `identity.db-spec.ts` | 40 | 0,717 s |
| `organization.db-spec.ts` | 31 | 6,619 s |
| `transport.db-spec.ts` | 25 | 6,045 s |
| `workflow.db-spec.ts` | 15 | 3,510 s |
| **Gjithsej** | **261** | **60,484 s** |

Suita e transportit ka 25 prova të reja. Prova e 26-të përdor një
rezervim real sintetik të P02.09 dhe verifikon të njëjtën kërkesë për
marrje para dhe pas lirimit të autorizuar të dhomës. Gjatë garave në
transaksione të ndryshme fitoi vetëm një rezervim i pajisjes, një marrje
e pacientit dhe një vendosje në shtratin e përbashkët. Transferimi
konkurrues ruajti vendosjen origjinale. Testet e privatësisë refuzuan
leximin/shkrimin ndërspitalor, funksionet e brendshme, shkrimin direkt,
ndërhyrjen në audit dhe përdorimin e workflow-t të përgjithshëm.
Rollback-u ktheu së bashku gjendjen e transportit, detyrën, caktimin,
auditin, outbox-in dhe idempotencën.

### Dështimet e vërejtura dhe korrigjimet

- Gjenerimi fillestar i Prisma dha `P1012` derisa u pasqyruan dy
  çelësat unikë kompozitë që mbështesin FK-të e transportit.
- Fixture-i i pastrimit kaloi nga ID e verifikimit te ID e detyrës
  sipas kontratës P02.10.01, rilexoi versionet para mbylljes dhe përdori
  metodën ekzistuese të mbylljes së pool-it. Instanca e mbetur nga prova
  e parë u identifikua dhe u ndal vetëm në dosjen e përkohshme të testit.
- Testet lexuan SQLSTATE origjinal nga Adapter PG dhe thirrën funksionet
  brenda shprehjes `SELECT`. U korrigjuan pritja `23514` për kategorinë
  e rezervuar të workflow-t dhe emri `request_id` në kontrollin
  e testit të mbylljes. Përsëritja e plotë raportoi 0 dështime.

Gjithsej kaluan **286 teste automatike**. Provat për përdorim fizik,
flukse mobile reale dhe njoftime të dorëzuara mbeten jashtë validimit
të kësaj pakete.
