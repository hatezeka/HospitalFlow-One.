
# P02.10.03 — Pajisjet dhe mirëmbajtja

Paketa shton regjistrin autoritativ të pajisjeve dhe mirëmbajtjen e kontrolluar
në PostgreSQL 18. Identiteti fizik, cikli i jetës, gjendja teknike, leja
operative, vendndodhja, rezervimi, evidenca dhe vendimi i rikthimit në
shërbim kanë modele të shprehura. Kërkesat e mirëmbajtjes përdorin
`hospitalflow_workflow` dhe identitetin e verifikuar të `DatabaseService`.

Katalogu MT-01–MT-13 vjen nga propozimi i paketës. Dokumentacioni i
shqyrtuar përcakton raportimin dhe ndjekjen e punës, ndërsa identifikuesit
MT të një katalogu të miratuar më vete nuk u gjetën. Vendimet për
kategoritë, kontekstet e rezervimit dhe orarin më poshtë janë vendime
inxhinierike të bazës. Protokollet fizike, procedurat e prodhuesve dhe
procedurat rregullatore presin miratim të domenit.

## Burimet autoritative

| Koncepti | Burimi |
| --- | --- |
| Spitali, roli dhe anëtarësia | `hospitalflow.hospitals`, `hospitalflow_iam`, stafi dhe caktimet ekzistuese të Care |
| Pajisja, pronësia dhe aftësia e deklaruar | `hospitalflow_equipment.assets`, `categories`, `asset_capabilities` |
| Vendndodhja dhe kujdestari | `asset_locations` dhe `assets.steward_department_id` lidhen me topologjinë Org. Vendosja Care zotëron okupimin e shtratit të pacientit. |
| Disponueshmëria e zakonshme | Lifecycle aktiv, deklarim operacional, gjendje `SERVICEABLE`, kategori aktive, rikthim i vlefshëm me checklistën aktuale dhe pa mbajtje ekskluzive. |
| Rezervimi ekskluziv | `hospitalflow_equipment.reservations`. Transporti ruan hollësitë e kërkesës dhe identifikuesit historikë. |
| Inspektimi, defektet dhe rikthimi | Checklistat e versionuara, inspektimet, defektet, vendimi i verifikimit Workflow dhe `service_releases`. |
| Detyra e punës | `hospitalflow_workflow.service_requests`, `tasks`, `task_assignments`, `task_verifications`. `maintenance_requests` ruan kuptimin teknik dhe referencat e asetit. |
| Evidenca dhe dërgesat e ardhshme | Audit, outbox dhe idempotencë ekzistuese në `hospitalflow_workflow`. |

## Identiteti dhe integrimi i transportit

- Çdo rekord i mëparshëm në `hospitalflow_transport.equipment_refs` përdor
  të njëjtën `id` në `assets`. Kategoria vjen nga `kind` ekzistues,
  kodi nga `reference` dhe deklarimi operacional nga flamujt ekzistues.
  FK-ja `(hospital_id,id,reference)` mbron mapimin e saktë. Gjendja
  teknike fillestare është `UNKNOWN`. Seriali, provat e inspektimit
  dhe vendimet e shërbimit mbeten bosh deri në regjistrim të autorizuar.
- Çdo rezervim transporti ruan UUID-në, kërkesën, asetin, kufijtë kohorë,
  aktorët dhe arsyen. Çasti i fillimit të përdorimit historik vjen vetëm
  nga një provë `PICKUP_CONFIRMED` brenda intervalit të atij rezervimi.
  FK-ja `(hospital_id,equipment_id,request_id,id)` lidh shtesën e
  transportit me rreshtin autoritativ. Trigger-i i urës shkruan marrjen
  dhe lirimin në të njëjtin transaksion me operacionin e transportit.
- `configure_equipment` mund të lidhë një kod identik ekzistues kur
  kategoria përputhet dhe aktori po e autorizon shprehimisht. Ngjashmëria
  e emrit, modeli ose kategoria nuk përdoren për bashkim. Unikësia e
  kodit spitalor dhe e identitetit `(spital,prodhues,model,serial)`
  mbrojnë regjistrin. Kombinimi me serial zbatohet vetëm kur të tre
  komponentët janë të pranishëm. Krahasimi përdor kapitalizim me
  kollacionin `C`. Asetet e importuara mund të kërkojnë pajtim fizik
  edhe kur mapimi historik është determinist.
- Katalogu mbështet `WHEELCHAIR`, `STRETCHER`, `TRANSPORT_BED`,
  `LABORATORY_EQUIPMENT`, `RADIOLOGY_EQUIPMENT`, `EMERGENCY_EQUIPMENT`
  dhe `GENERAL_HOSPITAL_EQUIPMENT`. Aftësitë e deklaruara
  `PATIENT_MOVEMENT`, `SPECIMEN_PROCESSING`, `IMAGING_SUPPORT`,
  `EMERGENCY_SUPPORT` dhe `GENERAL_USE` burojnë nga konteksti
  i kategorisë. Katalogu nuk vërteton aftësinë fizike ose certifikimin.
- Gjendja `UNKNOWN` dhe kufizimet bllokojnë rezervimin e ri, marrjen
  dhe nisjen e zakonshme. Transporti tashmë i nisur mund të regjistrojë
  arritjen, dorëzimin dhe mbylljen e autorizuar në kontratën e P02.10.02.
  Kufizimi shënon fazën e rezervimit dhe nevojën për vëmendje te auditi
  dhe outbox-i. Përgjegjësia e pacientit dhe rezervimi aktiv vazhdojnë
  deri te komanda e sigurt nga domeni zotërues. Politika e zëvendësimit
  fizik gjatë lëvizjes mbetet për autorizim të veçantë.

### Klasifikimi i modeleve të mëparshme

| Modeli | Klasifikimi dhe pronësia |
| --- | --- |
| `transport.equipment_refs`, `modes` | Zgjerim i asetit fizik dhe kategori e kërkuar nga mënyra e transportit. Kodi fizik kanonik ndodhet te `assets`. |
| `transport.equipment_reservations` | Kontekst historik dhe operacional për kërkesën e transportit, i lidhur me tabelën e përbashkët. |
| `ambulance.vehicles` | Identitet fizik i flotës me `fleet_code`, gjendje, turn dhe mision. Përfshirja si aset i rezervueshëm kërkon portë të përbashkët me misionin dhe rikuperimin. Flota vazhdon të autorizojë vetëm përdorimin e mjeteve të saj. |
| `ambulance.equipment_requirements`, `inspections`, `inspection_results` | Kërkesa për tipin e mjetit dhe evidencë inspektimi e ambulancës. Asnjë identitet fizik i pajisjes individuale nuk nxirret prej tyre. |
| `emergency.preparation_definitions`, `preparations`, `preparation_results`, `room_reservations` | Checklistë dhe prova përgatitjeje e emergjencës dhe rezervimi i dhomës. Gatishmëria mbetet te P02.09. |
| `cleaning.locations`, `categories`, checklistat dhe verifikimet | Vendndodhje, kategori dhe provë pastrimi. Lidhja e ardhshme e pastrimit individual kërkon UUID të pajisjes dhe politikë specifike. |

## ERD

```mermaid
erDiagram
  HOSPITAL ||--o{ CATEGORY : owns
  CATEGORY ||--o{ ASSET : categorizes
  ASSET ||--o{ ASSET_CAPABILITY : declares
  ASSET ||--o{ ASSET_LOCATION : locates
  ASSET ||--o| TRANSPORT_EQUIPMENT_REF : maps
  ASSET ||--o{ RESERVATION : holds
  RESERVATION ||--o| TRANSPORT_RESERVATION : extends
  ASSET ||--o{ DEFECT : reports
  ASSET ||--o{ MAINTENANCE_REQUEST : requires
  DEFECT o|--o{ MAINTENANCE_REQUEST : references
  SERVICE_REQUEST ||--o| MAINTENANCE_REQUEST : extends
  WORKFLOW_TASK ||--o| MAINTENANCE_REQUEST : executes
  MAINTENANCE_REQUEST ||--o{ WORK_RECORD : records
  CATEGORY ||--o{ INSPECTION_REVISION : versions
  INSPECTION_REVISION ||--|{ INSPECTION_ITEM : defines
  RESERVATION ||--o{ INSPECTION : scopes
  INSPECTION_REVISION ||--o{ INSPECTION : applies
  INSPECTION ||--|{ INSPECTION_RESULT : records
  MAINTENANCE_REQUEST ||--o{ MAINTENANCE_SUBMISSION : submits
  WORKFLOW_VERIFICATION ||--o| MAINTENANCE_SUBMISSION : decides
  INSPECTION ||--o| SERVICE_RELEASE : evidences
  ASSET ||--o| PREVENTIVE_SCHEDULE : schedules
  PREVENTIVE_SCHEDULE ||--|{ SCHEDULE_REVISION : versions
  SCHEDULE_REVISION ||--o{ PREVENTIVE_OCCURRENCE : generates
  MAINTENANCE_REQUEST ||--o| PREVENTIVE_OCCURRENCE : implements
```

Një aset ka me së shumti një vendndodhje aktive, një rezervim aktiv dhe
një kërkesë mirëmbajtjeje të hapur. Kërkesa e hapur dhe përdorimi fizik
mund të ekzistojnë njëkohësisht. Fillimi i mirëmbajtjes kërkon
rezervimin e saj ekskluziv.

## Fjalori fizik

Skema `hospitalflow_equipment` ka 17 tabela. `?` shënon fushë nullable.
PK-të `id` gjenerohen në PostgreSQL. Kohët e krijimit përdorin
`CURRENT_TIMESTAMP`; versionet fillojnë nga zero dhe numri i tentativës
nga një. Enum-et, parazgjedhjet dhe kufizimet e plota gjenden në burimin
SQL. [Migrimi i 12-të](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql).

| Tabela | Kolonat |
| --- | --- |
| `categories` | `id` UUID PK, `hospital_id` UUID, `code` `category_code`, `name` `varchar(120)`, `active` `boolean`, `version` `integer`, `created_at` `timestamptz(3)` |
| `assets` | `id` UUID PK, `hospital_id` UUID, `category_id` UUID, `steward_department_id` UUID?, `asset_code` `varchar(96)`, `display_name` `varchar(120)`, `manufacturer` `varchar(100)`?, `model` `varchar(100)`?, `serial_number` `varchar(100)`?, `lifecycle` `asset_lifecycle`, `condition` `technical_condition`, `operational_enabled` `boolean`, `safety_generation` `integer`, `version` `integer`, `created_at` `timestamptz(3)`, `retired_at` `timestamptz(3)`? |
| `asset_capabilities` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `code` `capability_code` |
| `asset_locations` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `building_id` UUID?, `floor_id` UUID?, `department_id` UUID?, `ward_id` UUID?, `room_id` UUID?, `assigned_by_staff_id` UUID, `assigned_at` `timestamptz(3)`, `ended_at` `timestamptz(3)`? |
| `reservations` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `request_id` UUID?, `purpose` `reservation_purpose`, `reserved_by_staff_id` UUID, `reserved_at` `timestamptz(3)`, `started_at` `timestamptz(3)`?, `released_by_staff_id` UUID?, `released_at` `timestamptz(3)`?, `end_reason` `reservation_end`? |
| `defects` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `reported_by_staff_id` UUID, `severity` `defect_severity`, `description` `varchar(240)`, `reported_at` `timestamptz(3)`, `resolved_by_staff_id` UUID?, `resolved_at` `timestamptz(3)`? |
| `maintenance_requests` | `request_id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `task_id` UUID, `department_id` UUID, `defect_id` UUID?, `kind` `work_kind`, `attempt` `integer`, `version` `integer`, `created_at` `timestamptz(3)`, `closed_at` `timestamptz(3)`? |
| `work_records` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `request_id` UUID, `attempt` `integer`, `recorded_by_staff_id` UUID, `description` `varchar(240)`, `recorded_at` `timestamptz(3)` |
| `inspection_revisions` | `id` UUID PK, `hospital_id` UUID, `category_id` UUID, `revision` `integer`, `published_by_staff_id` UUID, `published_at` `timestamptz(3)` |
| `inspection_items` | `id` UUID PK, `hospital_id` UUID, `revision_id` UUID, `code` `varchar(32)`, `label` `varchar(120)`, `mandatory` `boolean` |
| `inspections` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `category_id` UUID, `reservation_id` UUID, `revision_id` UUID, `inspector_staff_id` UUID, `safety_generation` `integer`, `asset_version` `integer`, `passed` `boolean`, `inspected_at` `timestamptz(3)` |
| `inspection_results` | `id` UUID PK, `hospital_id` UUID, `inspection_id` UUID, `revision_id` UUID, `item_id` UUID, `outcome` `check_outcome` |
| `maintenance_submissions` | `verification_id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `request_id` UUID, `task_id` UUID, `inspection_id` UUID, `attempt` `integer`, `rejection_reason` `rejection_reason`?, `created_at` `timestamptz(3)` |
| `service_releases` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `inspection_id` UUID, `authorized_by_staff_id` UUID, `safety_generation` `integer`, `authorized_at` `timestamptz(3)` |
| `preventive_schedules` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `version` `integer`, `created_at` `timestamptz(3)` |
| `schedule_revisions` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `schedule_id` UUID, `revision` `integer`, `department_id` UUID, `active` `boolean`, `start_date` `date`, `end_date` `date`, `interval_days` `integer`, `time_zone` `varchar(64)`, `revised_by_staff_id` UUID, `revised_at` `timestamptz(3)` |
| `preventive_occurrences` | `id` UUID PK, `hospital_id` UUID, `asset_id` UUID, `schedule_id` UUID, `revision_id` UUID, `request_id` UUID, `due_date` `date`, `created_at` `timestamptz(3)` |

Të gjitha FK-të përdorin `ON DELETE RESTRICT` dhe `ON UPDATE RESTRICT`.
Shumica e FK-ve përfshijnë spitalin si pjesë të çelësit. Kufizimet
e reja në skemën e transportit mbajnë identitet dhe pronësi të njëjtë
për asetin dhe rezervimin.

| Tabela | FK-të dhe unikësia shtesë |
| --- | --- |
| `categories` | `hospital_id` → `hospitalflow.hospitals(id)` · Unike `(hospital_id,id)`, `(hospital_id,code)` |
| `assets` | `(hospital_id,category_id)` → `categories(hospital_id,id)` · `(hospital_id,steward_department_id)` → `hospitalflow_org.departments(hospital_id,id)` · Unike `(hospital_id,id)`, `(hospital_id,asset_code)`, `(hospital_id,category_id,id)`, `(hospital_id,id,asset_code)` |
| `asset_capabilities` | `(hospital_id,asset_id)` → `assets(hospital_id,id)` · Unike `(hospital_id,asset_id,code)` |
| `asset_locations` | `(hospital_id,asset_id)` → `assets(hospital_id,id)` · `(hospital_id,building_id)` → `hospitalflow_org.buildings(hospital_id,id)` · `(hospital_id,floor_id)` → `hospitalflow_org.floors(hospital_id,id)` · `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)` · `(hospital_id,department_id,ward_id)` → `hospitalflow_org.wards(hospital_id,department_id,id)` · `(hospital_id,room_id)` → `hospitalflow_org.rooms(hospital_id,id)` · `(hospital_id,assigned_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` |
| `reservations` | `(hospital_id,asset_id)` → `assets(hospital_id,id)` · `(hospital_id,request_id)` → `hospitalflow_workflow.service_requests(hospital_id,id)` · `(hospital_id,reserved_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · `(hospital_id,released_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,asset_id,id)`, `(hospital_id,asset_id,request_id,id)` |
| `defects` | `(hospital_id,asset_id)` → `assets(hospital_id,id)` · `(hospital_id,reported_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · `(hospital_id,resolved_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,asset_id,id)` |
| `maintenance_requests` | `(hospital_id,request_id)` → `hospitalflow_workflow.service_requests(hospital_id,id)` · `(hospital_id,request_id,task_id)` → `hospitalflow_workflow.tasks(hospital_id,request_id,id)` · `(hospital_id,asset_id)` → `assets(hospital_id,id)` · `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)` · `(hospital_id,asset_id,defect_id)` → `defects(hospital_id,asset_id,id)` · Unike `(hospital_id,asset_id,request_id)`, `(hospital_id,request_id,task_id)` |
| `work_records` | `(hospital_id,asset_id,request_id)` → `maintenance_requests(hospital_id,asset_id,request_id)` · `(hospital_id,recorded_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` |
| `inspection_revisions` | `(hospital_id,category_id)` → `categories(hospital_id,id)` · `(hospital_id,published_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,id)`, `(hospital_id,category_id,id)`, `(hospital_id,category_id,revision)` |
| `inspection_items` | `(hospital_id,revision_id)` → `inspection_revisions(hospital_id,id)` · Unike `(hospital_id,revision_id,id)`, `(hospital_id,revision_id,code)` |
| `inspections` | `(hospital_id,category_id,asset_id)` → `assets(hospital_id,category_id,id)` · `(hospital_id,asset_id,reservation_id)` → `reservations(hospital_id,asset_id,id)` · `(hospital_id,category_id,revision_id)` → `inspection_revisions(hospital_id,category_id,id)` · `(hospital_id,inspector_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,asset_id,id)`, `(hospital_id,id,revision_id)`, `(hospital_id,asset_id,asset_version)` |
| `inspection_results` | `(hospital_id,inspection_id,revision_id)` → `inspections(hospital_id,id,revision_id)` · `(hospital_id,revision_id,item_id)` → `inspection_items(hospital_id,revision_id,id)` · Unike `(hospital_id,inspection_id,item_id)` |
| `maintenance_submissions` | `(hospital_id,asset_id,request_id)` → `maintenance_requests(hospital_id,asset_id,request_id)` · `(hospital_id,request_id,task_id)` → `maintenance_requests(hospital_id,request_id,task_id)` · `(hospital_id,task_id,verification_id)` → `hospitalflow_workflow.task_verifications(hospital_id,task_id,id)` · `(hospital_id,asset_id,inspection_id)` → `inspections(hospital_id,asset_id,id)` · Unike `(hospital_id,request_id,attempt)` |
| `service_releases` | `(hospital_id,asset_id,inspection_id)` → `inspections(hospital_id,asset_id,id)` · `(hospital_id,authorized_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,asset_id,inspection_id)` |
| `preventive_schedules` | `(hospital_id,asset_id)` → `assets(hospital_id,id)` · Unike `(hospital_id,asset_id)`, `(hospital_id,asset_id,id)` |
| `schedule_revisions` | `(hospital_id,asset_id,schedule_id)` → `preventive_schedules(hospital_id,asset_id,id)` · `(hospital_id,department_id)` → `hospitalflow_org.departments(hospital_id,id)` · `(hospital_id,revised_by_staff_id)` → `hospitalflow_care.staff(hospital_id,id)` · Unike `(hospital_id,schedule_id,revision)`, `(hospital_id,asset_id,schedule_id,id)` |
| `preventive_occurrences` | `(hospital_id,asset_id,schedule_id,revision_id)` → `schedule_revisions(hospital_id,asset_id,schedule_id,id)` · `(hospital_id,asset_id,request_id)` → `maintenance_requests(hospital_id,asset_id,request_id)` · Unike `(hospital_id,schedule_id,due_date)` |

### CHECK, indekset dhe historia

| Kontrolli | Kufiri |
| --- | --- |
| Identitet dhe lifecycle | Kodi i asetit dhe kodet e kontrollit kanë format të kufizuar. Fushat e etiketës ose tekstit kërkojnë përmbajtje pa karaktere kontrolli. Lifecycle terminal kërkon `retired_at` dhe mbyll deklarimin operacional. |
| Topologji | Kati kërkon ndërtesë. Reparti kërkon departament. Dhoma kërkon kat dhe departament. Komanda kontrollon hierarkinë dhe statusin aktual të organizatës. Vendndodhja e panjohur përfaqësohet duke mbyllur rreshtin aktiv. |
| Rezervim | `TRANSPORT` dhe `MAINTENANCE` lidhin një kërkesë Workflow. `INSPECTION` dhe `OPERATIONS` mbahen nga aktori i shënuar. Lirimi plotëson arsyen, aktorin dhe kohën së bashku. |
| Defekt dhe verifikim | Mbyllja e defektit shënon aktorin dhe kohën. `CORRECTIVE` kërkon defekt në të njëjtin aset. Rezultati lidhet me artikullin e revisionit përkatës. Arsyeja e refuzimit ruhet vetëm një herë. |
| Orari | `start_date < end_date`, datat e fundme, interval pozitiv, revision pozitiv dhe vetëm një kërkesë e gjeneruar për datën e orarit. |
| `equipment_serial_identity` | Unik i pjesshëm në spital dhe prodhues, model e serial të normalizuar. |
| `equipment_one_active_reservation`, `equipment_one_current_location`, `equipment_one_open_maintenance` | Indekse unike të pjesshme në `(hospital_id,asset_id)` përkatësisht kur `released_at`, `ended_at` ose `closed_at` është bosh. |
| `equipment_location_history_idx`, `equipment_reservation_history_idx` | Spital, aset dhe koha e fillimit të historisë. |
| `equipment_open_defect_idx`, `equipment_work_request_idx` | Defektet e hapura sipas spitalit dhe asetit. Regjistrimet e punës sipas spitalit, kërkesës dhe tentativës. |

Trigger-at mbrojnë identitetin e pandryshueshëm, rritjen e versionit,
mbylljet e njëhershme dhe historikun nga fshirja dhe `TRUNCATE`.
Kufizimet PostgreSQL vlejnë edhe kur dy transaksione kalojnë të njëjtin
kontroll paraprak. [Indekset e pjesshme në PostgreSQL 18](https://www.postgresql.org/docs/18/indexes-partial.html).

## Cikli dhe komandat

| Operacioni | Hyrja dhe autorizimi | Rezultati dhe prova |
| --- | --- | --- |
| `configure_category` | Admin spitali, leja e katalogut dhe versioni aktual | Kategori lokale me kod të qëndrueshëm dhe lifecycle aktiv ose joaktiv. |
| `register_asset` | Admin spitali ose admin i departamentit përgjegjës, kategori lokale aktive | Identitet `ACTIVE / UNKNOWN`, aftësi e deklaruar dhe event `asset.registered`. |
| `assign_steward`, `relocate` | Admin i autorizuar, version, topologji aktive, pajisje pa mbajtje ose punë të hapur | Kujdestari ose vendndodhja ndryshon me histori. Kontrolli i dhomës përdor topologjinë e transportit dhe Org. |
| `set_activation`, `retire` | Admin i autorizuar, pa mbajtje dhe pa mirëmbajtje të hapur | Aktivizim ose çaktivizim i shprehur. Nxjerrja nga përdorimi përfundimtar ruan identitetin dhe mbyll vendndodhjen. |
| `reserve`, `release` | Admin për `OPERATIONS`, teknik i departamentit për `INSPECTION`. Lirimi kërkon mbajtësin origjinal. | Një slot ekskluziv me kohë dhe aktor, plus version i ri i asetit. Rezervimi nga domenet `TRANSPORT` dhe `MAINTENANCE` hyn vetëm nga operacioni i domenit. |
| `report_defect` | Raportues me leje dhe kontekst departamental, ose roli i autorizuar në transportin e importuar pa kujdestar | Defekt i hapur, gjurmë e raportuesit dhe invalidim i evidencës. `OBSERVED` dhe `URGENT` shprehin prioritet operacional të raportit. |
| `restrict_asset` | Admin i autorizuar dhe shkak i kontrolluar | Gjendje kufizuese ose vazhdim i statusit të punës teknike në progres. Evidenca e mëparshme humbet vlefshmërinë. |
| `create_maintenance` | Admin i autorizuar në departament. Puna korrigjuese kërkon defektin e hapur të këtij aseti. | Kërkesë `EQUIPMENT_MAINTENANCE`, detyrë `EQUIPMENT_WORK` me verifikim, një punë e hapur për aset. |
| `set_priority` | Admin i autorizuar, kërkesë e hapur dhe version aktual | Prioritet i Workflow në kërkesë dhe detyrë me audit. |
| `assign_task`, `respond_assignment` | Admin i departamentit ose spitalit cakton staf. Tekniku efektiv i përgjigjet ofertës. | `PENDING → ASSIGNED → ACCEPTED` ose rikthim në `PENDING` pas refuzimit. |
| `start_maintenance` | Tekniku i pranuar dhe gjendje teknike kufizuese | Rezervim ekskluziv `MAINTENANCE`, detyrë `IN_PROGRESS`, aset `UNDER_MAINTENANCE`. |
| `record_work` | Tekniku i pranuar në detyrën aktive dhe me slot të miratuar | Regjistrim i pandryshueshëm, i lidhur me numrin e tentativës. |
| `publish_checklist` | Admin i spitalit, kategori aktive, versioni i fundit dhe artikuj të strukturuar | Revision dhe artikuj të pandryshueshëm. Kategoria është identiteti i shabllonit. |
| `record_inspection` | Tekniku me mbajtje aktive inspektimi ose i pranuar në mirëmbajtjen përkatëse | Evidencë e artikujve aktualë. Vlerat e lejuara janë `PASS`, `FAILED`, `NOT_TESTED`, `NOT_APPLICABLE`. Mungesat regjistrohen si `NOT_TESTED`. |
| `submit_maintenance` | Tekniku i pranuar, punë e regjistruar në tentativën aktuale dhe inspektimi efektiv i mbajtjes | Dorëzim në `PENDING_VERIFICATION`. Një rezultat negativ mund të dërgohet për refuzim të shprehur. |
| `verify_repair` | Teknik tjetër në departament, i ndryshëm nga inspektuesi dhe dorëzuesi. Për miratim kërkohet evidencë aktuale dhe pozitive. | Miratimi jep `VERIFIED` dhe zgjidh vetëm defektin e lidhur. Refuzimi ruan arsyen dhe hap tentativën korrigjuese duke ruajtur mbajtjen. |
| `finish_maintenance` | Admin i autorizuar. Përfundimi kërkon `VERIFIED`. Anulimi i zakonshëm lejohet para fillimit. | Detyra dhe kërkesa mbyllen atomikisht me lirimin kur aplikohet. Autorizimi për shërbim mbetet një veprim i veçantë. |
| `restore_service` | Admin i autorizuar i ndryshëm nga inspektuesi, provë e fundit pozitive në revision dhe gjeneratë aktuale, pa defekte, punë ose mbajtje të hapur. Prova e riparimit kërkon vendim `APPROVED` dhe kërkesë `COMPLETED`. | Vendim i ruajtur në `service_releases`, gjendje `SERVICEABLE` dhe event i dedikuar. E njëjta portë zbatohet për komisionimin e një aseti të ri me inspektim të veçantë. |
| `configure_schedule`, `generate_due` | Admin i departamentit ose spitalit, versioni efektiv dhe datë në intervalin lokal | Revision i pandryshueshëm dhe maksimumi një kërkesë për orar e datë. |

Projeksionet `discover`, `category_catalog`, `checklist`,
`maintenance_queue` dhe `history` japin kontekst teknik. Lista e
disponueshme kombinon gjendjen teknike, politikën e zgjedhjes dhe
rezervimin aktual. Çdo mutacion kontrollon përsëri autorizimin dhe
gjendjen në transaksion.

### Matrica e gjendjeve dhe bllokimeve

| Hyrja | Kalimi | Kushti kryesor |
| --- | --- | --- |
| Regjistrim ose migrim | `UNKNOWN` | Konfigurohet vetëm identiteti ose deklarimi i mëparshëm operacional. |
| Defekt ose kufizim | `DEFECT_REPORTED` ose `OUT_OF_SERVICE` | Rritet `safety_generation` dhe ndalohet përdorimi i ri. Kur mirëmbajtja është tashmë aktive, gjendja e saj ruhet dhe prova bëhet e vjetër. |
| Mirëmbajtja fillon | `UNDER_MAINTENANCE` | Nuk ka rezervim konkurrues. Tekniku ka pranuar. |
| Dorëzim | `PENDING_VERIFICATION` | Ka evidencë dhe punë për tentativën e saktë. |
| Refuzim | `UNDER_MAINTENANCE` | Rriten tentativa dhe gjenerata e sigurisë. Gjurmët e dorëzimit mbeten. |
| Miratim | `VERIFIED` | Inspektimi i fundit është pozitiv dhe aktual. Vetëm defekti i lidhur mund të zgjidhet. |
| Mbyllje e verifikuar | `VERIFIED` ose një kufizim i mëvonshëm | Mbyll punën dhe liron mbajtjen, duke ruajtur gjendjen aktuale të asetit. |
| Rikthim i autorizuar | `SERVICEABLE` | Inspektim i vlefshëm, aktor i veçantë dhe pa punë, defekte ose mbajtje konfliktuale. |
| Revision i ri i checklistës | Historiku ruhet, porta operative refuzon provën e vjetër | Rezervimi i ri dhe marrja kërkojnë autorizim bazuar në revisionin aktual. |
| Çaktivizim, riaktivizim ose pensionim | `ACTIVE ↔ INACTIVE`, `RETIRED` terminal | Operacion i shprehur dhe pa përgjegjësi aktive mbi këtë aset. |

Mungesa ose dështimi i një artikulli të detyrueshëm bllokon miratimin.
Rezervimi aktiv ndahet në `HELD` dhe `IN_USE` sipas provës së fillimit.
Për transportin, `IN_USE` nis me marrjen e konfirmuar të pacientit.
Kufizimi regjistron `attentionRequired` kur një rezervim transporti
ka kaluar në përdorim. Identifikuesi i mbajtjes mbetet në audit.
Një kërkesë e hapur mund të planifikohet gjatë rezervimit, ndërsa puna
fizike e mirëmbajtjes pret lirimin.

### Orari parandalues

Një aset ka një orar parandalues të versionuar. Datat përdorin
`[start_date,end_date)` në zonën IANA të spitalit, ruajtur në çdo
revision. Ditët përllogariten nga data fillestare me interval të plotë
ditësh. Gjenerimi i autorizuar kërkon ditë lokale të arritur dhe
revision aktiv. I njëjti orar dhe datë kthejnë të njëjtën kërkesë edhe
kur dy thirrje garojnë. Çaktivizimi mbyll gjenerimin e ri. Lejimi
operacional i pajisjes mbështetet te evidenca e sigurisë. Plani i
mirëmbajtjes dokumenton datën dhe punën e krijuar. Ai nuk vërteton punën
e kryer. Mbajtjet ekskluzive me orë fillimi të planifikuar dhe ekzekutimi
automatik i planifikuesit janë të shtyra.

## Autorizimi dhe privilegjet

Katalogu shton 22 leje dhe 46 lidhje role–leje në role ekzistuese.
Të gjitha mutacionet kërkojnë identitet të verifikuar, profil,
anëtarësim, staf dhe spital aktiv. Kategoria, aseti, kërkesa,
pozicioni dhe regjistrimet kontrollohen në të njëjtin spital.

| Roli | Lejet e shtuara |
| --- | --- |
| `HOSPITAL_ADMIN` | `equipment.catalog.manage` dhe të gjitha lejet e `DEPARTMENT_ADMIN` me shtrirje spitalore. |
| `DEPARTMENT_ADMIN` | `equipment.asset.read`, `equipment.asset.register`, `equipment.asset.manage`, `equipment.asset.retire`, `equipment.location.manage`, `equipment.reservation.manage`, `equipment.defect.report`, `equipment.restriction.manage`, `equipment.service.restore`, `maintenance.request.create`, `maintenance.task.assign`, `maintenance.priority.manage`, `maintenance.request.close`, `maintenance.schedule.manage`, `maintenance.history.read`. |
| `MAINTENANCE_STAFF` | `equipment.asset.read`, `equipment.defect.report`, `equipment.inspection.record`, `maintenance.task.accept`, `maintenance.task.execute`, `maintenance.task.submit`, `maintenance.task.verify`, `maintenance.work.record`, `maintenance.history.read`. |
| `TRANSPORT_COORDINATOR`, `TRANSPORT_STAFF`, `NURSE`, `HEAD_NURSE`, `DOCTOR`, `CLEANING_SUPERVISOR` | `equipment.defect.report` në kontekstin përkatës. |

| Konteksti | Kontrolli i zbatuar |
| --- | --- |
| Regjistri dhe vendndodhja | Admini i spitalit punon në tenant-in e vet. Admini departamental kërkon kujdestari të caktuar dhe kontrolle në departamentin e destinacionit. Caktimin e kujdestarit e autorizon vetëm admini i spitalit. |
| Raportuesi | Departamenti i kujdestarit dhe leja efektive. Për referencat e transportit ende pa kujdestar, raportimi mund të kryhet nga admini i spitalit ose personel transporti me lejen përkatëse në atë spital. |
| Tekniku | Caktim aktiv në departament. Hapat e punës, inspektimi i mirëmbajtjes dhe dorëzimi kërkojnë caktimin efektiv të pranuar. |
| Verifikuesi | Teknik aktiv i departamentit dhe i ndryshëm nga inspektuesi dhe dorëzuesi. |
| Rikthimi | Admini i autorizuar në kontekstin e asetit dhe i ndryshëm nga inspektuesi. |
| Leximi | Projeksion teknik me kontekst. Stafi i mirëmbajtjes merr metadata për asetet ose punën në departamentin përkatës. Kujdestaria ose caktimi i punës nuk zgjeron aksesin në Care. |

| Roli SQL | Skema dhe tabelat | Funksionet |
| --- | --- | --- |
| Pronari i migrimeve | Pronësi, DDL dhe administrim i objekteve | Ekzekutim i funksioneve të brendshme dhe publike. |
| `hospitalflow_runtime` | `USAGE` vetëm në skemë dhe enum-et e nevojshme. Pa privilegje tabele. Të 17 tabelat zbatojnë RLS kufizuese me `USING (false)` dhe `WITH CHECK (false)`. | `EXECUTE` vetëm në 29 hyrjet e shprehura. `SECURITY DEFINER` përdor `search_path = pg_catalog, pg_temp` dhe referenca të kualifikuara. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Pa akses në skemën e re. | Pa ekzekutim të API-së ose ndihmësve. |

Workflow i përgjithshëm refuzon kërkesat e mbrojtura të mirëmbajtjes.
Identiteti i aktorit vjen nga sesioni i verifikuar nga backend-i.
Kredenciali runtime mbetet kufi besimi i backend-it. Testet futën
edhe një grant të përkohshëm te roli jopronar dhe verifikuan se RLS
vazhdonte të mohonte rreshtat. [RLS në PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

## Transaksionet, idempotenca dhe auditimi

- Komandat e asetit kyçin rreshtin kanonik, më pas listën që përdorin
  si kategori, scope, rezervim, kërkesë Workflow dhe evidencë. Shkrimet
  e mirëmbajtjes marrin kyçjen e asetit para prindit Workflow dhe
  shtesës së mirëmbajtjes. Publikimi i checklistës kyç kategorinë.
  Lexuesit që autorizojnë përdorimin marrin kyçje të përbashkët mbi
  kategorinë dhe verifikojnë versionin aktual.
- Transporti mban rendin Care → Workflow → kërkesa e transportit.
  Kur shkruan referencë historike, kyç referencën para asetit
  kanonik. Porta e marrjes kyç asetin përpara se të shënojë
  përdorimin. Rruga e mirëmbajtjes ose kufizimit nuk merr kyçje në
  rreshtat e transportit. Kështu, mbajtja kanonike përdoret për
  kufizimin dhe auditin pa ndryshuar fazën e transportit.
- Rezervimi, përdorimi, lirimi, kufizimi, regjistrimi i provës dhe
  vendimi për shërbim përditësojnë versionin e asetit. Vendimi i
  kërkesës kontrollon versionin e mirëmbajtjes. Indekset unike ruajnë
  ekskluzivitetin kur transaksionet takohen. Versioni i vjetër
  kthen `40001`, konflikti i unikësisë `23505`, gjendja e
  papërshtatshme `23514` dhe konteksti i ndaluar `42501`.
  Rifreskimi i gjendjes dhe retry me kuptim i takojnë klientit.
  [Kyçja në PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html).
- `hospitalflow_workflow.claim` dhe `retain_result` ruajnë
  çelësin sipas spitalit, subjektit dhe operacionit dhe krahasojnë
  hash-in e argumenteve. Autorizimi rishikohet para kthimit të
  rezultatit të ruajtur. Çelësi identik me argumente të ndryshme
  refuzohet. Evidenca ruhet në të njëjtin transaksion me mutacionin.
- Ngjarjet `equipment.*` përdorin asetin, kategorinë, rezervimin ose
  vendimin teknik si burim. Ngjarjet `maintenance.*` lidhen me
  kërkesën Workflow. Auditi ruan aktorin, spitalin, burimin dhe
  gjendjen përkatëse. Outbox v1 ruan vetëm `requestId` kur
  aplikohet dhe `resourceId`. Përshkrimet teknike, serialet dhe
  të dhënat e pacientit nuk futen në mesazhe. `published_at` mbetet
  në pritje të infrastrukturës së autorizuar të publikimit.

## Gjurmueshmëria MT-01–MT-13

Referencat MT përshkruajnë aftësitë e databazës në fushëveprimin e
paketës. Për përdorim mobil, endpoint-et e ardhshme duhet të përdorin
`DatabaseService.transactionAs` dhe të ekspozojnë vetëm projeksionet
përkatëse. [Suita e pajisjeve dhe mirëmbajtjes](../../backend/test/database/equipment.db-spec.ts).

| ID dhe rasti | Entiteti dhe komanda | Leja dhe kriteri i pranimit | Prova dhe varësia e ardhshme |
| --- | --- | --- | --- |
| MT-01 — Regjistro pajisjen | `categories`, `assets`, `asset_capabilities`, `register_asset` | `equipment.asset.register`, kujdestari lokal, identitet unik dhe gjendje `UNKNOWN`. | Retry, kode të dyfishta, serial opsional, tenant i gabuar dhe hartëzim transporti. Pajtim fizik dhe identifikim mobil më vonë. |
| MT-02 — Raporto defekt | `defects`, `report_defect` | `equipment.defect.report`, staf dhe kontekst aktiv, aktor e kohë e verifikuar. | Replay i njëjtë, profil i çaktivizuar, tenant tjetër, ruajtje e defektit të hapur. Formulari teknik dhe UX për eskalim mbeten. |
| MT-03 — Krijo kërkesë | `maintenance_requests`, Workflow, `create_maintenance` | `maintenance.request.create`, aset lokal, defekt i saktë kur kërkohet dhe një punë e hapur. | Defekt i asetit tjetër refuzohet dhe lidhja e defektit ruhet. Endpoint-i i ardhshëm merr aset e kontekst. |
| MT-04 — Vendos prioritet | `service_requests`, `tasks`, `set_priority` | `maintenance.priority.manage`, version dhe admin i kontekstit. | Prioriteti shfaqet në radhë, tekniku dhe versioni i vjetër refuzohen. Përparësitë operative kërkojnë udhëzim të domenit. |
| MT-05 — Cakto stafin | `task_assignments`, `assign_task` | `maintenance.task.assign`, teknik aktiv lokal, pa vetëcaktim. | Stafi joaktiv dhe jashtë departamentit refuzohen. Radha e caktimeve mbetet për API dhe mobil. |
| MT-06 — Prano detyrën | `task_assignments`, `respond_assignment` | `maintenance.task.accept`, punonjësi i ofertës dhe versioni i fundit. | Pranimi i aktorit tjetër refuzohet dhe detyra bëhet `ACCEPTED`. |
| MT-07 — Nxirre nga përdorimi | `assets`, `reservations`, `restrict_asset` | `equipment.restriction.manage`, kufizim i shprehur dhe version aktual. | Rezervimi kundrejt kufizimit, pickup kundrejt kufizimit dhe transport me përgjegjësi aktive. Përjashtimet presin procesin fizik. |
| MT-08 — Fillo riparimin | `start_maintenance`, `reservations`, `tasks` | `maintenance.task.execute`, caktim i pranuar, kufizim teknik dhe pa mbajtje mospërputhëse. | Mbajtja e transportit ose operacionit bllokon fillimin. Pas lirimit të autorizuar krijohet slot i mirëmbajtjes. |
| MT-09 — Regjistro punën | `work_records`, `record_work` | `maintenance.work.record`, aktori i pranuar dhe tentativa efektive. | Përshkrimi i punës ruhet, historia refuzon modifikim dhe tentativa e re kërkon gjurmë të re. |
| MT-10 — Verifiko riparimin | `inspection_revisions`, `inspections`, `maintenance_submissions`, `verify_repair` | `maintenance.task.verify`, teknik tjetër dhe verifikim i pavarur i provës aktuale. | Mungesa, dështimi, prova e vjetruar dhe vetëverifikimi refuzohen. Refuzimi ruan tentativën dhe mbajtjen. |
| MT-11 — Rikthe në shërbim | `service_releases`, `restore_service` | `equipment.service.restore`, aktor i ndarë, provë pozitive dhe pa pengesa të hapura. | Përfundimi mbetet `VERIFIED`, defekti tjetër bllokon, gara me raportim ruan sigurinë. Kontrollet fizike mbeten për njerëzit e autorizuar. |
| MT-12 — Planifiko mirëmbajtjen | `preventive_schedules`, `schedule_revisions`, `preventive_occurrences`, `generate_due` | `maintenance.schedule.manage`, interval pozitiv dhe datë lokale e arritur, version e de-duplikim. | Dy gjenerime japin një kërkesë. Revisionet dhe orari joaktiv verifikohen. Planifikuesi automatik mbetet i shtyrë. |
| MT-13 — Lexo historikun | `history`, `maintenance_queue`, auditi dhe outbox-i | `maintenance.history.read`, shtrirje spitalore ose departamentale, metadata minimale. | RLS me role reale të kufizuara, historia e pajisjes, rollback dhe mohim i aksesit në Care. UI dhe konsumuesit e ngjarjeve mbeten. |

## Kontratat ndërmjet domeneve

Asetet e pranueshme për integrim identifikohen nga `(hospital_id,asset_id)`.
Operacionet e ardhshme të rezervimit duhet të përdorin tabelën
`hospitalflow_equipment.reservations` dhe portën aktuale të sigurisë.
Konsumi i ngjarjeve v1 deduplikohet me ID-në e outbox-it dhe rilexon
gjendjen aktuale me autorizim. Këto kontrata ruajnë ndarjen e evidencës
teknike nga vendimi klinik.

| Domeni dhe gjendja | Burimi dhe destinacioni | Autoriteti dhe të dhënat | Rezervimi, transaksioni dhe ngjarja | Dështimi dhe puna e shtyrë |
| --- | --- | --- | --- | --- |
| Transporti — i zbatuar | Referenca dhe rezervimi i P02.10.02 → aset dhe rezervim kanonik me UUID të njëjtë. | Koordinatori rezervon në kontekst dhe klinicisti konfirmon marrjen. Rreshti kanonik përdor vetëm identifikues pune, pa diagnoza ose kartelë. | Kyçja e kërkesës së transportit dhe e referencës paraprin asetin. Rezervimi dhe update-i i transportit janë atomikë. Retry ekzistues dhe `equipment.reservation.created` ose `released`. | Joaktivizimi teknik pengon rezervimin dhe marrjen. `equipment.transport.attention_required` dokumenton nevojën për trajtim, me mbajtjen aktive të ruajtur. Zëvendësimi në lëvizje është i shtyrë. |
| Ambulanca — kontratë e ardhshme | `vehicles` mban identitetin e flotës. Tipi dhe `equipment_requirements` përcaktojnë kushtet e ambulancës. | Vetëm rolet aktuale të flotës autorizojnë mjetin dhe inspektimin. Lidhja e ardhshme përdor UUID të konfirmuar, pa të dhëna misioni në auditin e asetit. | Përfshirja e mjetit kërkon të njëjtën portë ekskluzive me turnin, rikuperimin dhe misionin. Lidhja e pajisjeve të identifikueshme duhet të hyjë me kontekst flotë, pastaj aset, në një transaksion me retry dhe ngjarje version 1. | Dispeçeria dhe rikuperimi vazhdojnë sipas kontratave ekzistuese. Evidenca e përgjithshme `SERVICEABLE` nuk zëvendëson inspektimin. Pajtim fizik dhe lidhje e mjeteve presin paketë të miratuar. |
| Emergency Team Connect — kontratë e ardhshme | `incoming_cases`, `preparation_definitions`, `preparation_results` dhe rezervime dhome. Pajisja e identifikuar mund të lidhet me aset kanonik. | Personeli pritës i autorizuar. Vetëm identifikuesi i pajisjes dhe gjendja operative duhet t'i dalin roleve të përgatitjes. | Konteksti pritës dhe lock-u i rastit paraprijnë asetin. Slot-i do të jetë kanonik dhe idempotent. Përgatitja teknike regjistron evidencë të veçantë edhe pas një riparimi. | Dështimi mban detyrat e përgatitjes të hapura. Gatishmëria, dhoma dhe përgjegjësia përdorin P02.09. Kontrata e rezervimit emergjent të pajisjes mbetet për zbatim. |
| Pastrimi — kufij të verifikuar | Evidenca P02.10.01 për dhomën. Evidenca e ardhshme e pajisjes duhet të përdorë UUID të asetit. | Role pastrimi dhe verifikimi të autorizuara, identifikues aseti dhe version politikash pa përmbajtje klinike. | E ardhmja kërkon provë të lidhur me kategorinë, checklistën, vendin, afatin dhe invalidimin, nën kyçje të asetit. Konsum idempotent sipas ngjarjes. | Prova e dhomës nuk heq defekt ose kufizim. Politikat specifike të pastrimit të pajisjes duhen miratuar më vonë. |
| Care — kufij ekzistues | `staff`, caktimi departamental dhe topologjia japin kontekst. Okupimi dhe historia klinike qëndrojnë në Care. | Aktori duhet të ketë rolin kontekstual operativ të pajisjes. Prania e lidhjes Care nuk jep leje teknike. | Pa rezervim klinik të asetit në këtë paketë. Konteksti i ardhshëm klinik duhet të kyçë episodin, kërkesën dhe asetin sipas kontratës së transportit. | Dështimi teknik ruan vendosjen dhe autoritetin klinik. Përdorimet e tjera klinike mbeten për paketat përkatëse. |
| Workflow — i zbatuar | `service_requests`, `tasks`, caktimet dhe verifikimet → shtesa e mirëmbajtjes, provat dhe outbox-i. | Rol dhe caktim efektiv, ndarje detyrash dhe leje të domenit. Vetëm metadata teknike. | Aset → prind Workflow → shtesa dhe detyra. Mutacioni dhe ngjarja janë atomike. Retry përdor kontratën e përbashkët. | Bypass-i i përgjithshëm refuzohet. Refuzimi ruan evidencën dhe hap tentativë korrigjuese. |
| Laboratori P02.10.04 — kontratë e ardhshme | Kategoria `LABORATORY_EQUIPMENT` dhe aftësia `SPECIMEN_PROCESSING` → aset i përshtatshëm dhe rezervim për aktivitet të autorizuar. | Staf i laboratorit me kontekst të verifikuar. Projekto vetëm UUID, kategori, vend, gjendje teknike, disponueshmëri dhe çelës prove. | Kyç aktivitetin dhe asetin, rivlerëso disponueshmërinë dhe shkruaj slot-in kanonik në një transaksion. Ngjarje e versionuar dhe retry sipas aktivitetit. | Kufizimi, inspektimi i vjetër ose përplasja pengojnë caktimin. Urdhrat, mostrat, rezultatet dhe LIS kërkojnë paketën pasuese. |
| Radiologjia P02.10.05 — kontratë e ardhshme | `RADIOLOGY_EQUIPMENT` dhe `IMAGING_SUPPORT` → aset, ekzaminim dhe mbajtje e planifikuar kur miratohet. | Staf i autorizuar i departamentit dhe kërkesë e vlefshme. Projekto gjendjen teknike dhe konfliktet, pa imazhe ose të dhëna klinike. | Ekzaminim dhe aset brenda të njëjtit kufi. Intervale të ardhshme duhet të hyjnë në të njëjtën tabelë me rregull temporal dhe kontrollin e shërbimit. Idempotencë sipas ekzaminimit. | Gjendja e ekzaminimit nuk përfundon nga mirëmbajtja. Planifikimi temporal, PACS dhe DICOM mbeten për paketë të miratuar. |
| Farmacia P02.10.06 — kontratë e ardhshme | Aktivitet i autorizuar farmacie → kategori e aprovuar dhe identitet i pajisjes. | Role farmacie dhe autorizim i departamentit, pa informacion medikamentesh në ngjarjet e asetit. | Aktivitet → aset. Përdor slot të përbashkët dhe retry vetëm kur puna kërkon ekskluzivitet. | Pajisja e kufizuar vendos bllokim operacional. Inventari dhe operacionet farmaceutike mbeten të shtyra. |
| Ushqyerja P02.10.07 — kontratë e ardhshme | Aktivitet i shërbimit ushqimor → aset i autorizuar dhe prova të veçanta higjiene kur kërkohen. | Kontekst departamental dhe leja e shërbimit, pa plane ose të dhëna pacienti në auditin e asetit. | Aktivitet → aset. Slot kanonik vetëm për punën ekskluzive. Version ngjarjeje dhe retry të kontekstit. | Konflikti ose kufizimi pengon përdorimin e ri. Rregullat ushqimore dhe evidenca fizike presin paketën e tyre. |

## Regjistri i punës së mbetur

| Gjendja | Fusha |
| --- | --- |
| Zbatuar | Identiteti kanonik dhe transporti, topologjia, mbajtja ekskluzive, defektet, cikli i punës dhe verifikimit, rikthimi i autorizuar dhe gjenerimi parandalues me thirrje eksplicite. |
| Pjesërisht | Raste aktive me kufizim regjistrojnë nevojën për trajtim dhe ruajnë përgjegjësinë. Rikuperimi fizik dhe pajtimi real i identitetit presin një proces të miratuar. |
| Bllokuar nga politika e domenit | Inspektimi fizik, validimi klinik i pajisjes, certifikimi rregullator, verifikimi i kualifikimit teknik dhe procedurat e prodhuesit. |
| Shtyrë | Barcode ose RFID, telemetri e pajisjeve, prokurimi, furnitorët, pjesët e këmbimit, garancia, vlerësimi financiar dhe amortizimi. |
| Shtyrë | Rezervimet me interval orar, rregulla eksplicite të afateve, planifikuesi automatik, sinkronizimi offline, API dhe integrimi mobil dhe dërgimi real i njoftimeve. |
| Patestuar në terren | Pajisjet, riparimi, përdorimi klinik dhe përdorimi fizik testohen vetëm si kontrata të të dhënave me fixture sintetike në këtë paketë. |

Lista ekzistuese e kërkesave të pambyllura mbetet në dokumentet përkatëse.
Hapi i rekomanduar është **P02.10.04 — Laboratori**, pas miratimit të
lidhjes së aktivitetit me asetin dhe portës së autorizimit.
[Roadmap-i dhe arkitektura](overview.md).

## Skedarët e paketës

| Ndryshimi | Skedarët |
| --- | --- |
| Krijuar | [Migrimi i 12-të](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql), [suita e pajisjeve](../../backend/test/database/equipment.db-spec.ts) dhe ky dokument. |
| Përditësuar | [schema.prisma](../../backend/prisma/schema.prisma), [historiku i migrimeve](../../backend/prisma/migrations/README.md), [overview.md](overview.md) dhe [miratimi i P02.10.03](../../AGENTS.md). |
| Përditësuar | `test/database/postgres-fixture.ts` për emrin e izoluar të kësaj pakete dhe fazën e 11 migrimeve. |
| Përditësuar | `hospital.db-spec.ts`, `care.db-spec.ts`, `workflow.db-spec.ts`, `coordination.db-spec.ts`, `appointment.db-spec.ts`, `ambulance.db-spec.ts`, `emergency.db-spec.ts`, `cleaning.db-spec.ts`, `transport.db-spec.ts` për historikun e ri dhe numrat e katalogut. Fixture-i i transportit komisionon pajisjet sintetike përmes inspektimit dhe lirimit real të sigurisë. |

## Historiku dhe SHA-256

Prova e vendosjes nga zero aplikoi të 12 migrimet dhe krahasoi skemën e
vendosur me Prisma. Prova inkrementale aplikoi 11 migrimet, krijoi
rezervime sintetike transporti të përfunduara dhe aktive, aplikoi
migrimin e 12-të dhe përsëriti vendosjen. Ajo krahasoi pamjet origjinale,
UUID-të, kohët dhe checksum-et në `hospitalflow_meta._prisma_migrations`.
Një kontroll tjetër krahasoi 11 vlerat e vjetra me raportin P02.10.02.
[Provat e P02.10.02](internal-patient-transport.md).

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
| `20261202120000_create_equipment_and_maintenance` | `d1610be25b1ffe94ce4b505f67e94cab4554c6529fcf1721c926a889bde8410b` |

## Regjistri i validimit më 2 dhjetor 2026

Mjedisi përdori PostgreSQL 18.0, Node.js 24.22.1 dhe npm 11.19.1.
Prisma CLI, Client dhe Adapter PG ishin 7.10.1, `pg` ishte 8.23.1 dhe
Nest CLI ishte 12.0.15.

Inventari i P02.10.02 kishte 25 prova në `transport.db-spec.ts` dhe
një provë të ndërlidhjes me rezervimin e dhomës në `emergency.db-spec.ts`.
Prandaj numri ishte 26 prova të reja, ndërsa koha e raportuar për
25 prova i përkiste vetëm skedarit të transportit. Baza rezultuese
ishte 261 prova PostgreSQL, 20 unit dhe 5 E2E.
[Prova e rezervimit të dhomës](../../backend/test/database/emergency.db-spec.ts)
dhe [raporti P02.10.02](internal-patient-transport.md).

| Komanda e ekzekutuar | Kodi | Rezultati |
| --- | --- | --- |
| `npm.cmd run build` | 0 | Build-i NestJS dhe gjenerimi i klientit Prisma kaluan. |
| `npm.cmd run lint` | 0 | Oxlint me analizë të tipave kaloi. |
| `npm.cmd test` | 0 | 20/20 unit në 3 skedarë. Vitest raportoi 2,70 s gjithsej dhe 1,69 s për fazën e testeve. |
| `npm.cmd run test:e2e` | 0 | 5/5 E2E në 1 skedar. Vitest raportoi 3,22 s gjithsej dhe 1,86 s për fazën e testeve. |
| `npx.cmd --no-install tsc --noEmit` në backend dhe mobile | 0 dhe 0 | Kontrolli TypeScript kaloi në të dy projektet. |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | 0 dhe 0 | Modeli dhe klienti me 17 entitetet e reja kaluan. |
| `prisma migrate deploy` nga zero dhe në përsëritje | 0 | Të 12 migrimet kaluan në PostgreSQL 18 të izoluar. |
| `prisma migrate deploy --config <fixture>`, pastaj `prisma migrate deploy` | 0 dhe 0 | Kalimi me 11 migrimet, identitetet dhe rezervimet e vjetra dhe historiku i përdorimit. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Pa dallim në strukturat që modelon Prisma. Testet e katalogut kontrolluan kufizimet e shprehura në SQL. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-fund` | 0 dhe 0 | 131 paketa prodhimi. Prova Node në loopback importoi klientin dhe adapter-in, hapi Nest dhe mori `/health` 200 dhe `/health/ready` 503 me DB testimi qëllimisht të padisponueshme. |
| `npm.cmd audit --json` dhe `npm.cmd audit --omit=dev --json` | 0 dhe 0 | 0 gjetje nga baza P02.10.02 dhe 0 gjetje pas kësaj pakete në të dy auditimet. Manifesti dhe lockfile-i i repository-t ruajtën të njëjtat rezolucione. |
| `git status --short --branch` dhe `git diff --check` | 0 dhe 0 | `feature/hospitalflow-one-architecture`. Puna është në working tree lokal. Git raportoi paralajmërime LF/CRLF për `AGENTS.md` dhe skedarin mobil të ndryshuar paraprakisht. |

Në provën e parë të suitave të plota, dy pohime të reja të historikut
lexuan indeksin nga një varg literal në testet e pastrimit dhe emergjencës.
TypeScript kapi të njëjtin problem. Kontrollet u korrigjuan për të
lexuar rezultatin e historikut përkatës. Rregullat e sigurisë dhe
pohimet e mëparshme të këtyre testeve u ruajtën.

### PostgreSQL dhe koha e provave

`npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>`
përfundoi me kod 0. Kaluan **280/280** prova në 12 suita PostgreSQL, duke
përfshirë 261 ekzistuese dhe 19 të reja. Bashkë me unit dhe E2E,
rezultati është **305/305** teste.

Koha e murit për suitën PostgreSQL ishte **239,93 s**. Fixture-i i
pajisjeve zgjati **50,626 s** deri te databaza e migruar dhe
të dhënat sintetike të përgatitura. Përsëritja e migrimit në provën
e historikut zgjati **1,382 s**. Shumat e trupave të testeve
nga raporti JSON renditen më poshtë. Ato përfshijnë përsëritjen e
migrimit kur është pjesë e provës dhe përjashtojnë përgatitjen e
suite-s dhe çmontimin. Matjet i përkasin vetëm fixture-ve të testimit.

| Suita | Passed | Koha e trupave të testeve |
| --- | ---: | ---: |
| `ambulance.db-spec.ts` | 23 | 4,907 s |
| `appointment.db-spec.ts` | 23 | 2,974 s |
| `care.db-spec.ts` | 19 | 4,538 s |
| `cleaning.db-spec.ts` | 20 | 5,429 s |
| `coordination.db-spec.ts` | 18 | 3,992 s |
| `emergency.db-spec.ts` | 24 | 9,024 s |
| `equipment.db-spec.ts` | 19 | 3,361 s |
| `hospital.db-spec.ts` | 23 | 4,668 s |
| `identity.db-spec.ts` | 40 | 0,505 s |
| `organization.db-spec.ts` | 31 | 5,557 s |
| `transport.db-spec.ts` | 25 | 4,910 s |
| `workflow.db-spec.ts` | 15 | 3,193 s |
| **Gjithsej** | **280** | **53,057 s** |

Katalogu i vendosur kishte 134 tabela domeni, 23 role, 204 leje dhe
483 lidhje role–leje. Testet e reja verifikuan 17 politika RLS kufizuese,
29 hyrje publike me privilegje të shprehura dhe katër indekse unike të
pjesshme të pajisjeve. Roli runtime dhe roli anonim u provuan me lidhje
PostgreSQL jopronare dhe pa `BYPASSRLS`. Provat konkurruese ruajtën
vetëm një mbajtje të hapur, treguan përplasjen e saktë të versionit,
dhe konfirmuan se defekti ose kufizimi ruan transportin aktiv,
vendosjen Care dhe përparësinë e sigurisë. Kërkesa e mirëmbajtjes, detyra, rezervimi, auditi, outbox-i dhe çelësat e retry kaluan provat
e commit-it dhe rollback-ut. Suite-t e ambulancës, emergjencës,
pastrimit dhe transportit kaluan së bashku me paketën.


## Zgjerimi P02.10.05 — intervalet e përbashkëta

Migrimi i 14-të zbaton kontratën e planifikimit të Radiology në tabelën
ekzistuese `hospitalflow_equipment.reservations`. Asetet, rezervimet dhe kohët
historike mbajnë identitetet e tyre. `planned_start` dhe `planned_end` janë NULL
për mbajtjet e menjëhershme dhe formojnë intervalin `[)` për planet.
`confirmed_at` dallon planin nga rezervimi i konfirmuar. GiST me
`btree_gist` nga P02.07 ndalon mbivendosjen në të njëjtin spital e aset.

Hyrjet e vjetra Transport, Maintenance, Laboratory, Inspection dhe Operations
vazhdojnë të përdorin portën kanonike. Një mbajtje e menjëhershme me fund të
panjohur konflikton me çdo plan të pazgjidhur. Një përdorim i nisur pas fundit
të orarit e mban indeksin e zënies deri në lirim eksplicit. Skadimi i një
plani të panisur shënohet `MISSED` me vendim të autorizuar. Konflikti kohor
dhe konflikti fizik verifikohen edhe gjatë aktivizimit.

`plan_maintenance_slot` dhe `change_maintenance_slot` lidhen me kërkesën e
mirëmbajtjes dhe lejen `equipment.maintenance.schedule`. Nisja e
mirëmbajtjes përdor planin e konfirmuar kur ekziston. `read_reservation_schedule`
paraqet gjendjet teknike dhe instancat UTC për asetin. Kufizimi teknik gjatë
përdorimit radiologjik regjistron `equipment.radiology.attention_required`
dhe e mban rezervimin ndërsa përgjegjësia është e pazgjidhur.

[Kontratat, matrica e përputhshmërisë dhe provat P02.10.05](radiology-coordination.md).


## Integrimi P14.02 në backend

P14.02 lidh kontratat e mësipërme me endpoint-e të autorizuara, projeksione të kufizuara dhe kursore të nënshkruara. Gjurmueshmëria MT dhe kriteret teknike EQ-MNT dokumentohen në kontratën e API-së. [Kontratat P14.02](equipment-maintenance-management-api.md)
