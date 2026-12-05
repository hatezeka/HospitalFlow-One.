# Ambulanca dhe misionet në databazë — P02.08

P02.08 mbulon flotën spitalore, ekuipazhin, turnin, inspektimin, misionin dhe përgjegjësinë gjatë transportit. Përdor spitalet, identitetin, anëtarësitë, rolet, stafin dhe regjistrin e pacientëve ekzistues. Lifecycle-i i misionit ruhet në `hospitalflow_ambulance`. Motori i P02.05 jep idempotencën, auditin dhe outbox-in. Ngjarjet `ambulance.*` dhe `appointment.*` përdorin të njëjtin regjistër me `request_id NULL`. Ngjarjet e detyrave ruajnë kërkesën e tyre. [Migrimi i tetë me DDL-në e plotë dhe operacionet SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql).

## Kërkesat dhe vendimet

`MODELI.md`, `BISEDAT.md` dhe `HARTA.md` dokumentojnë MVP-në e pastrimit. Katalogu AM-01 deri në AM-24 vjen nga kërkesa P02.08. Pragu teknik i GPS-it, dritaret kohore dhe gjendjet më poshtë janë vendime të kësaj baze. Rregullat operative të shërbimeve reale dhe rregullat klinike presin specifikimet përkatëse.

- Çdo automjet dhe ekuipazh kanë një spital operues. Tipat dhe aftësitë konfigurohen për atë spital. Organizatat e pavarura EMS, licencat dhe kualifikimet e verifikuara kërkojnë model të miratuar.
- Turni kërkon një drejtues automjeti dhe një udhëheqës me detyrë klinike. Çdo anëtar mund të ketë vetëm një anëtarësi aktive në ekuipazh. Përbërja mbyllet për ndryshime sa kohë është aktiv turni. Stafi dhe anëtarësia rivlerësohen gjatë autorizimit.
- Lista e pajisjeve përcaktohet nga konfigurimi i spitalit. Testet përdorin vetëm një kërkesë sintetike. Gjendja e disponueshme kërkon inspektimin e fundit të vlefshëm, kontroll të kaluar për çdo artikull të detyrueshëm dhe konfirmim njerëzor për pastrim e furnizim.
- Çdo mision ka deri në një pacient paraspitalor. Regjistrimi me pacient të panjohur krijon kod të përkohshëm në regjistrin ekzistues. Lidhja e një pacienti ekzistues kërkon tashmë qasje të vlefshme në atë rekord.
- Pas regjistrimit të pacientit, mbyllja e përgjegjësisë kërkon dëshmi transferimi nga pala pritëse. Në P02.08, dorëzimi i paraqitur mbetet `HANDOVER_PENDING`. Rezultati `NO_TRANSPORT` mund të përfundojë vetëm nga vendngjarja kur ekuipazhi nuk ka marrë përgjegjësi për pacient dhe nuk ka kërkesë mbështetjeje të hapur. [Kontrata e integrimit për P02.09](emergency-coordination-contract.md).

## Marrëdhëniet

```mermaid
erDiagram
    HOSPITAL ||--o{ FLEET_TYPE : zoteron
    HOSPITAL ||--o{ CAPABILITY : katalog
    HOSPITAL ||--o{ CREW : operon
    HOSPITAL ||--o{ MISSION : operon
    HOSPITAL ||--o| OPERATING_REVISION : serializon
    FLEET_TYPE ||--o{ TYPE_CAPABILITY : klasifikon
    CAPABILITY ||--o{ TYPE_CAPABILITY : lidhet
    FLEET_TYPE ||--o{ VEHICLE : tipi
    FLEET_TYPE ||--o{ REQUIREMENT : kerkon
    CREW ||--o{ CREW_MEMBER : historiku
    STAFF ||--o{ CREW_MEMBER : personeli
    VEHICLE ||--o{ SHIFT : turni
    CREW ||--o{ SHIFT : mbulon
    SHIFT ||--o{ INSPECTION : provon
    INSPECTION ||--o{ INSPECTION_RESULT : permban
    REQUIREMENT ||--o{ INSPECTION_RESULT : matet
    SHIFT ||--o{ MISSION_ASSIGNMENT : caktohet
    MISSION ||--o{ MISSION_ASSIGNMENT : historiku
    MISSION ||--o{ SCENE_LOCATION : vendngjarja
    MISSION ||--o| PREHOSPITAL_ENCOUNTER : pacienti
    PATIENT ||--o{ PREHOSPITAL_ENCOUNTER : regjistri
    PREHOSPITAL_ENCOUNTER ||--o{ CARE_RECORD : deshmite
    CARE_RECORD |o--o| CARE_RECORD : korrigjimi
    MISSION ||--o{ DESTINATION : historiku
    HOSPITAL ||--o{ DESTINATION : pritja_e_deklaruar
    MISSION ||--o{ GPS_SAMPLE : pozicioni
    DESTINATION ||--o{ ETA_ESTIMATE : vleresimi
    MISSION ||--o{ SUPPORT_REQUEST : mbeshtetja
    DESTINATION ||--o{ PREARRIVAL_REPORT : sinjali
    GPS_SAMPLE |o--o{ PREARRIVAL_REPORT : evidence
    ETA_ESTIMATE |o--o{ PREARRIVAL_REPORT : vleresimi
    PREHOSPITAL_ENCOUNTER ||--o| HANDOVER : dorezimi
    DESTINATION ||--o{ HANDOVER : destinuar
```

## Fjalori i të dhënave

Identifikuesit janë `uuid`, me `gen_random_uuid()` për PK-të `id`. Kohët janë `timestamptz(3)`. Kolonat e krijimit, regjistrimit dhe bashkimit marrin `CURRENT_TIMESTAMP` si default, ndërsa operacionet që varen nga koha aktuale shkruajnë kohën e databazës. `?` shënon kolonë nullable. Lidhjet e reja përdorin `ON UPDATE RESTRICT ON DELETE RESTRICT`. Veprimet ruajnë `hospital_id` në çelësat kompozitë. Përjashtimi i qëllimshëm është referenca e kufizuar për te spitali pritës. [Skema Prisma dhe marrëdhëniet](../../backend/prisma/schema.prisma).

| Tabela | Fushat dhe rregullat |
| --- | --- |
| `operating_revisions` | `hospital_id` PK dhe FK te spitali. `revision bigint DEFAULT 0`, jonegativ. |
| `fleet_types` | `id,hospital_id,code varchar(32),label varchar(120),created_at,retired_at?`. Çelësa unikë `(hospital_id,id)` dhe `(hospital_id,code)`. Arkivimi kryhet një herë. |
| `capabilities` | Të njëjtat kolona me `kind capability_kind` me vlerat `TRANSPORT` dhe `EQUIPMENT`. Një aftësi e arkivuar mbetet në historikun e konfigurimit. |
| `type_capabilities` | `id,hospital_id,type_id,capability_id,created_at`. FK kompozite te tipi dhe aftësia, lidhje unike për tipin dhe aftësinë brenda spitalit. |
| `equipment_requirements` | `id,hospital_id,type_id,code varchar(32),label varchar(120),mandatory,created_at`. FK te tipi. Çelësa `(hospital_id,type_id,id)` dhe `(hospital_id,type_id,code)`. |
| `vehicles` | `id,hospital_id,type_id,fleet_code varchar(32),label varchar(120),availability DEFAULT OFF_DUTY,inspection_after_version DEFAULT 0,retired_at?,version DEFAULT 0,created_at,updated_at`. FK te tipi. Kodi unik në spital. `(hospital_id,type_id,id)` verifikon tipin në inspektim. Vargu i revision-it dhe gjendja terminale mbrohen nga CHECK dhe trigger. |
| `crews` | `id,hospital_id,code varchar(32),label varchar(120),created_at,retired_at?`. Kod unik brenda spitalit dhe lidhje historike me anëtarësitë. |
| `crew_members` | `id,hospital_id,crew_id,staff_id,duty,is_lead DEFAULT false,joined_at,ended_at?`. FK kompozite te ekuipazhi dhe stafi. Udhëheqësi duhet të ketë detyrë `CLINICIAN`. Indekse unike të pjesshme për stafin aktiv dhe udhëheqësin aktiv të ekuipazhit. |
| `shifts` | `id,hospital_id,vehicle_id,crew_id,opened_by_staff_id,closed_by_staff_id?,opened_at,closed_at?`. Mbyllja regjistron kohën dhe aktorin së bashku. Vetëm një turn aktiv për automjet dhe ekuipazh. `(hospital_id,vehicle_id,id)` lidhet me caktimin dhe inspektimin. |
| `inspections` | `id,hospital_id,vehicle_id,shift_id,type_id,staff_id,cleaned,restocked,vehicle_version,recorded_at`. FK te turni, tipi i automjetit dhe autori. Inspektimi është unik në revizionin e automjetit. `(hospital_id,type_id,id)` lidh rezultatet. |
| `inspection_results` | PK `(inspection_id,requirement_id)`. Kolona `hospital_id,type_id,result check_result`. FK-të në të njëjtin spital dhe tip parandalojnë rezultate të përziera. Vlerat janë `PASS`, `FAILED`, `MISSING`. |
| `missions` | `id,hospital_id,reference varchar(32),created_by_staff_id,status DEFAULT ASSIGNED,reason?,version DEFAULT 0,created_at,updated_at,closed_at?`. Referencë unike në spital. Arsye për refuzim ose mbyllje dhe timestamp për gjendje terminale. |
| `mission_assignments` | `id,hospital_id,mission_id,vehicle_id,shift_id,assigned_by_staff_id,assigned_at,ended_at?,disposition?,reason?`. Çelësa te misioni, turni me të njëjtin automjet dhe aktori. Vetëm një caktim i hapur për mision ose automjet. Mënyra e përfundimit ruan `DECLINED`, `CANCELLED`, `REASSIGNED` ose `NO_TRANSPORT`. |
| `scene_locations` | `id,hospital_id,mission_id,staff_id,mission_version,source,latitude?,longitude?,accuracy_m?,address varchar(200)?,created_at`. Koordinata në çift ose adresë. Burimi dallon `DISPATCH_REPORT`, `CREW_REPORT`, `CREW_CONFIRMED`. Unik brenda revizionit të misionit. Vendndodhja e panjohur paraqitet pa rresht. |
| `prehospital_encounters` | `id,hospital_id,mission_id,patient_id,staff_id,created_at`. Një episod paraspitalor për mision. FK kompozite me regjistrin e pacientit dhe stafin e spitalit operues. |
| `care_records` | `id,hospital_id,mission_id,encounter_id,staff_id,kind,occurred_at,recorded_at,supersedes_id? UNIQUE,retracted DEFAULT false`. Misioni dhe episodi përputhen. FK e vetë-referencuar kërkon spitalin, episodin dhe të njëjtin lloj. Një rresht paraprak merr deri në një korrigjim pasues. |
| `destinations` | `id,hospital_id,mission_id,receiving_hospital_id,staff_id,mission_version,selected_at`. Histori në rend revizioni. Përzgjedhja e spitalit pritës është referencë te spitali, me autorizim të veçantë për qasje te misioni. |
| `gps_samples` | `id,hospital_id,mission_id,staff_id,latitude,longitude,accuracy_m,measured_at,received_at,source varchar(20) DEFAULT CREW_DEVICE`. Automjeti nxirret nga caktimi i misionit. Dublikatat kufizohen sipas misionit, autorit dhe kohës së matjes. |
| `eta_estimates` | `id,hospital_id,mission_id,destination_id,staff_id,arrival_estimate,recorded_at,mission_version,uncertainty_seconds?,source varchar(20) DEFAULT CREW_ESTIMATE`. FK te versioni i destinacionit dhe stafit. Versioni është unik sipas misionit. Vlerësimi ruhet në dritaren 24-orëshe pas regjistrimit. |
| `support_requests` | `id,hospital_id,mission_id,staff_id,kind,reason,created_at,withdrawn_at?,withdrawn_by_staff_id?`. Një kërkesë e hapur për lloj dhe mision. Tërheqja ruan aktorin dhe kohën. |
| `prearrival_reports` | `id,hospital_id,mission_id,destination_id,staff_id,kind,eta_id?,gps_sample_id?,created_at`. Një event për lloj dhe version destinacioni. Lidhjet me ETA dhe GPS verifikojnë misionin dhe destinacionin. `NEARBY` kërkon mostër GPS. |
| `handovers` | `id,hospital_id,mission_id UNIQUE,encounter_id,destination_id,prepared_by_staff_id,submitted_by_staff_id?,prepared_at,submitted_at?`. Përgatitja dhe dorëzimi i vetëm lidhen me të njëjtin mision, pacient dhe destinacion. |

Listat e aktiveve skanohen nga indekset e pjesshme. Indekset e zakonshme mbulojnë anëtarësitë, turnin, inspektimin, caktimet historike, pacientin, kujdesin dhe kërkesat e mbështetjes. `(hospital_id,mission_id,measured_at DESC,received_at DESC,id DESC)` zgjidh pozicionin efektiv. Regjistri i auditit indekson eventet e ambulancës sipas spitalit dhe ID-së së misionit. [Indekset e pjesshme në PostgreSQL 18](https://www.postgresql.org/docs/18/indexes-partial.html).

## Turni dhe gatishmëria

| Operacioni | Aktori dhe parakushtet | Rezultati |
| --- | --- | --- |
| `register_vehicle`, `create_fleet_type`, `create_capability`, `map_capability`, `create_requirement` | Administratori i flotës me staf, profil dhe anëtarësi aktive. Referencat duhet të jenë në të njëjtin spital. | Konfigurim i gjurmueshëm dhe automjet fillestar `OFF_DUTY`. |
| `register_crew`, `set_crew_member`, `retire_catalog` | Administratori me lejen përkatëse. Roli IAM duhet të përputhet me detyrën e re. Përbërja ndryshon jashtë turneve aktive. | Caktim i ri ose mbyllje historike. Tipi arkivohet pasi automjetet që e përdorin të jenë arkivuar. |
| `activate_shift` | Udhëheqësi i ekuipazhit ose administratori i autorizuar. Automjet aktiv `OFF_DUTY`, ekuipazh i plotë dhe version aktual. | Turn aktiv dhe `INSPECTION_REQUIRED`. |
| `record_inspection` | Anëtar aktiv i turnit me `ambulance.equipment.inspect`. Automjeti duhet të jetë në pritje të inspektimit, i disponueshëm ose në rikuperim. | Ruan rezultatin për çdo artikull të tipit. Artikulli pa përgjigje merr `MISSING`. Inspektimi i një automjeti `AVAILABLE` kërkon konfirmim të ri. |
| `confirm_readiness` | Udhëheqësi i turnit, versioni aktual dhe inspektimi i fundit pas kufirit të revizionit. Të gjitha kontrollet e detyrueshme kanë kaluar. Pastrimi dhe furnizimi janë konfirmuar. | `AVAILABLE` dhe audit me shenjues për rikuperimin. Një katalog pa artikuj të detyrueshëm bllokon disponueshmërinë. |
| `set_vehicle_state` | Administratori administron `MAINTENANCE ↔ OFF_DUTY` pa turn aktiv. Administratori ose udhëheqësi shënon turnin `UNAVAILABLE` dhe rifillon nga `INSPECTION_REQUIRED`. | Evidencë e veçantë për kufizimin e mirëmbajtjes dhe rishqyrtim pas rifillimit. |
| `complete_shift`, `retire_vehicle` | Mbyllja nga udhëheqësi ose administratori vetëm pa përgjegjësi të hapur. Arkivimi i automjetit nga administratori pas mbylljes së turnit dhe nga `OFF_DUTY`. | Turni merr aktorin dhe kohën e mbylljes. Kur turni mbyllet automjeti kalon në `OFF_DUTY`. |

Vlefshmëria e inspektimit lidhet me turnin dhe revizionin. Aktivizimi, rikuperimi dhe rifillimi vendosin kufi të ri. Inspektimi duhet ta tejkalojë kufirin, të mbulojë konfigurimin aktual dhe të jetë prova e fundit e regjistruar. Shtimi i një artikulli të detyrueshëm ose revokimi i një roli mund të bëjë që `vehicle_status` të kthejë `INSPECTION_REQUIRED` edhe kur gjendja e ruajtur është `AVAILABLE`. Rezervimi dhe nisja kontrollojnë të njëjtën provë.

## Gjendjet e misionit

Çdo ndryshim i misionit me ndikim në gjendje ose përgjegjësi kërkon `missions.version` aktual. Koha gjenerohet nga databaza. Publikimet GPS përdorin kohën e matjes, kufirin aktiv të caktimit dhe çelës riprovimi. Operacionet e lejuara shënohen më poshtë. Shkelja e gjendjes kthen `23514`, versioni i vjetër `40001` dhe konteksti i palejuar `42501`.

| Tranzicioni | Leja dhe evidenca | Automjeti dhe ngjarja |
| --- | --- | --- |
| Krijim → `ASSIGNED` | Dispeçeri aktiv me `ambulance.mission.assign` zgjedh turn aktiv me automjet dhe ekuipazh të gatshëm. | `RESERVED`. Outbox `ambulance.mission.assigned`. |
| `ASSIGNED` ose `DECLINED` → `ASSIGNED` | Dispeçeri krijues zgjedh turn tjetër. Caktimi i kaluar ruhet me përfundim `REASSIGNED` kur ishte ende i hapur. | Rezervim i ri atomik. Mbyllja e caktimit të vjetër auditohet. |
| `ASSIGNED` → `ACCEPTED` ose `DECLINED` | Udhëheqësi i caktuar me `ambulance.mission.respond`. Pranimi kontrollon gatishmërinë aktuale. Refuzimi kërkon arsye të koduar. | Pranimi mban `RESERVED`. Refuzimi liron automjetin dhe kontrollon gjendjen e gatishmërisë. |
| `ASSIGNED`, `ACCEPTED`, `DECLINED` → `CANCELLED` | Dispeçeri krijues me arsye, përpara nisjes dhe pa përgjegjësi ndaj pacientit. | Liron caktimin nëse ekziston. |
| `ACCEPTED` → `EN_ROUTE_TO_SCENE` | Anëtar aktiv i caktuar me `ambulance.mission.execute`. Turni, ekuipazhi dhe gatishmëria rivlerësohen. | `ON_MISSION`. Nisja regjistrohet veçmas. |
| `EN_ROUTE_TO_SCENE` → `AT_SCENE` | I njëjti kontekst, konfirmim njerëzor. | Mban `ON_MISSION`. Matja GPS mbetet provë më vete. |
| `AT_SCENE` → `PATIENT_ENCOUNTER` | Anëtari me detyrë klinike dhe `ambulance.patient.register` krijon referencë të përkohshme ose lidh pacient që mund ta lexojë. | Ruan episodin paraspitalor me përgjegjësinë e misionit. |
| `PATIENT_ENCOUNTER` → `PICKED_UP` | Udhëheqësi me `ambulance.patient.register`, pacient i regjistruar dhe destinacion aktiv. | Merr pacientin në transport me veprim eksplicit. |
| `PICKED_UP` → `TRANSPORTING` | Anëtar aktiv me `ambulance.mission.execute`, ende me pacient dhe destinacion aktiv. | Fillim i veçantë i transportit. |
| `TRANSPORTING` → `AT_HOSPITAL` | Anëtar aktiv konfirmon identifikuesin e përzgjedhjes aktuale të destinacionit. | Mban `ON_MISSION`. Regjistron mbërritjen. |
| `AT_HOSPITAL` → `HANDOVER_PENDING` | Udhëheqësi me `ambulance.handover.submit` dërgon dorëzimin e përgatitur për këtë pacient dhe destinacion. | Ruhet caktimi dhe gjenerohet `ambulance.handover.submitted`. Përgjegjësia mbetet te ekuipazhi. |
| `AT_SCENE` → `NO_TRANSPORT` | Udhëheqësi me `ambulance.mission.complete` konfirmon `NO_PATIENT_ASSUMED`, pa episod paraspitalor ose mbështetje të hapur. | Mbyll misionin dhe caktimin. Automjeti kalon në `RECOVERY_REQUIRED`. |

`record_scene` shton evidencë të atribuuar. Dispeçeri krijues raporton para mbërritjes në vendngjarje. Ekuipazhi i caktuar raporton ose konfirmon manualisht vendndodhjen në gjendjet e lejuara. `request_support` krijon kërkesë operative të gjurmueshme sipas llojit. Tërheqja kërkon autorin ose udhëheqësin aktiv. Alokimi i personelit, pajisjeve ose ambulancave i takon sistemit pasues të dispeçimit.

## Pacienti, telemetria dhe dorëzimi

Episodi paraspitalor lidhet me `hospitalflow_care.patients` në spitalin operues. Kur identiteti mungon, regjistri përdor `TEMPORARY` dhe kod të gjeneruar. Lidhja e llogarisë, verifikimi i identitetit, bashkimi i rekordeve dhe pranimi në spital kanë lifecycle të veçantë. Procesi i ardhshëm i pajtimit duhet të ruajë kodin fillestar dhe gjurmën e provës së verifikimit.

`record_care` ruan pohimin e atribuuar `ASSESSMENT` ose `INTERVENTION` nga autor i kontekstit klinik. Shënohen koha e kryerjes dhe koha e regjistrimit. Korrigjimi i autorit origjinal shton një rresht me `supersedes_id` dhe shenjues të tërheqjes. Përmbajtja klinike, njësitë, matjet, klasifikimi, medikamentet dhe dozat kërkojnë specifikim. Mungesa e evidencës paraqitet me mungesë rreshti. Vlera numerike e matjes nuk supozohet.

Koordinatat janë gradë dhjetore WGS 84 me gjerësi `[-90,90]` dhe gjatësi `[-180,180]`. Saktësia horizontale në metra është pozitive dhe maksimumi 10 000 për kontratën e këtij paketi. Burimi `CREW_DEVICE` identifikon deklarimin e ekuipazhit për mostrën. Integrimi që verifikon pajisjen fizike mbetet i shtyrë. Pranohen matje deri dy minuta në të ardhmen dhe deri 24 orë të vonuara, brenda intervalit të caktimit me tolerancë dy minuta te kufiri fillestar. Mostra e së ardhmes bëhet efektive vetëm pas mbërritjes së kohës së deklaruar. Renditja përdor kohën e matjes, pastaj kohën e marrjes dhe ID-në për barazimet. Mbi 60 sekonda pozicioni shënohet i vjetruar. Leximi i historikut kufizohet në 24 orë dhe deri 200 rreshta për kërkesë. Ruajtja afatgjatë, pastrimi i autorizuar dhe sinkronizimi offline presin politikë. Modeli përdor koordinata të validuara dhe query sipas misionit, prandaj këtu mjaftojnë indekset PostgreSQL.

`set_eta` ruan vlerësimin e deklaruar nga ekuipazhi, destinacionin që ai mbulon dhe pasigurinë në sekonda kur disponohet. Një vlerësim është efektiv deri pesë minuta nga regjistrimi vetëm gjatë transportit dhe para orës së vlerësuar. `read_transport` kthen `CURRENT`, `STALE` ose `UNAVAILABLE`. Një devijim i destinacionit kërkon vlerësim tjetër. Koha absolute në funksionet e leximit del si ISO 8601 UTC. Integrimi me hartën mund të përdorë `read_scene` ose destinacionin e versionuar me leje. Llogaritja e itinerarit dhe ETA nga ofrues i jashtëm mbetet punë pasuese.

`submit_prearrival` regjistron `PRE_ARRIVAL` ose `NEARBY` një herë për version destinacioni. Udhëheqësi deklaron afërsinë gjatë transportit dhe kontrata kërkon GPS të freskët me saktësi të deklaruar deri 100 m. Ky është prag teknik për cilësinë e mostrës. Dërgimi, marrja dhe konfirmimi i njoftimit janë hapa të tjerë. Pragu i afërsisë gjeografike, njoftimi automatik dhe shërbimi real i dërgimit presin konfigurim. Mbërritja vjen nga tranzicioni eksplicit i misionit.

`prepare_handover` dhe `submit_handover` lidhin të njëjtin episod, pacient dhe version destinacioni. Prezantimi i dorëzimit ndryshon gjendjen në `HANDOVER_PENDING`. Autorizimi i pritësit, sqarimet, pranimi dhe transferimi janë kontrata të P02.09. Prandaj mbyllja e turnit, anulimi dhe rezultati pa transport bllokohen për misionin që mban përgjegjësi. [Specifikimi i palës pritëse](emergency-coordination-contract.md).

## Autorizimi dhe privilegjet

Të gjitha lejet kanë prefiksin `ambulance.`. Rolet e katalogut ekzistues mbeten burimi i roleve spitalore. Funksionet nxjerrin stafin dhe aktorin nga identiteti i transaksionit. Detyra e ekuipazhit duhet të përputhet me rolin që mban lejen.

| Roli | Lejet pas prefiksit dhe konteksti |
| --- | --- |
| `HOSPITAL_ADMIN` | `fleet.read`, `fleet.manage`, `crew.manage`, `shift.manage`, `availability.manage`. Administrim i automjeteve dhe turneve në spital. |
| `EMERGENCY_DISPATCHER` | `fleet.read`, `mission.assign`, `mission.read.assigned`, `location.read`, `history.read`. Katalog flote dhe operacione të kufizuara te misionet që ka krijuar. |
| `AMBULANCE_DRIVER` | `crew.operate`, `fleet.read`, `equipment.inspect`, `mission.read.assigned`, `mission.execute`, `location.publish`, `location.read`, `eta.update`, `support.request`, `history.read`. Kërkon detyrën `DRIVER` dhe caktimin përkatës. |
| `PARAMEDIC`, `EMERGENCY_DOCTOR`, `EMERGENCY_NURSE` | Lejet e përbashkëta të ekuipazhit më sipër me detyrën `CLINICIAN`, plus `shift.manage`, `readiness.confirm`, `availability.manage`, `mission.respond`, `patient.register`, `assessment.record`, `intervention.record`, `clinical.read`, `destination.manage`, `prearrival.submit`, `handover.submit`, `mission.complete`. Konfirmimi, pranimi, zgjedhja e destinacionit, marrja e pacientit dhe dorëzimi kërkojnë udhëheqësin e caktuar. |

Ekuipazhi i caktuar dhe dispeçeri krijues mund të lexojnë pjesën e lejuar të misionit. Historiku i misionit terminal lejon anëtarët e caktimit historik me rol ende efektiv. Leximi GPS dhe vendngjarja kërkojnë caktim aktiv ose dispeçerin krijues me lejen përkatëse. Leximi klinik kërkon detyrë klinike aktive brenda misionit dhe lejen e posaçme. Përzgjedhja e një spitali pritës nuk jep qasje te të dhënat e spitalit operues.

| Roli PostgreSQL | Sipërfaqja |
| --- | --- |
| Pronari i migrimeve | DDL dhe kontroll teknik. Trigger-at mbrojnë historikun dhe identitetin e rreshtave. |
| `hospitalflow_runtime` | `USAGE` në skemë, `EXECUTE` vetëm mbi kontratat e deleguara. SELECT i kufizuar në kolonat operative të `vehicles` dhe `missions` me RLS. Gjendja operative e flotës lexohet përmes `vehicle_status`. |
| `PUBLIC`, `anon`, `authenticated`, `hospitalflow_identity_sync` | Qasje e mohuar nga parazgjedhja. |

RLS aktivizohet në 22 tabela. Politikat `vehicles_read` dhe `missions_read` mbulojnë projeksionet direkte. Tabelat e tjera përdorin projeksione të kontrolluara nga funksionet, me default deny për qasje të drejtpërdrejtë. Çdo `SECURITY DEFINER` cakton `search_path = pg_catalog, pg_temp`, kualifikon objektet dhe kontrollon kontekstin. Kufiri i besimit është backend-i që thërret `DatabaseService.transactionAs` me identitet të verifikuar. [Politikat e rreshtave në PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

## Transaksionet, konkurrenca dhe auditi

Rendi i shkrimeve është spitali aktiv me `FOR SHARE`, shkrimi i revizionit të spitalit, kontrolli i stafit, pastaj misioni ose automjeti me `FOR UPDATE` kur ka rresht ekzistues. Identiteti, leja dhe konteksti kontrollohen përpara rikthimit të një rezultati idempotent. Të gjithë shkruesit e ambulancës në një spital kalojnë përmes të njëjtit revizion. Kjo bashkërendon aplikimin e rregullave të gatishmërisë, mbylljen e turnit dhe rezervimet, edhe me snapshot të vjetër. Indekset unike të pjesshme janë mbrojtja e databazës për caktimet dhe turnet e hapura. Spitalet kanë rreshta të pavarur të revizionit. Matja e kapacitetit dhe ingest-i me frekuencë reale presin mjedis të autorizuar. [Kyçjet e rreshtave në PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html).

Çelësi i P02.05 përfshin spitalin, aktorin, operacionin, çelësin e riprovimit dhe hash-in e argumenteve. Rifutja e të njëjtit operacion kthen UUID-në e parë kur aktori e ruan kontekstin. Refuzimi dhe përfundimi pa pacient përdorin caktimin historik për të kontrolluar të njëjtin aktor edhe pas lirimit. Roli ose anëtarësia e revokuar bllokon edhe riprovimin. Parametrat e ndryshëm me të njëjtin çelës dhe dublikatat e ndaluara japin `23505`. Konflikti i revizionit apo i snapshot-it thërret rikthim të kontrolluar në transaksion të ri. Dështimi tërheq biznesin, auditin, outbox-in dhe rezultatin idempotent bashkë.

`workflow_events` ruan spitalin, identitetin e atribuuar, burimin, llojin dhe ndryshimin e nevojshëm. Ngjarjet operative për misionin, destinacionin, ETA-n, mbështetjen, paralajmërimin dhe dorëzimin mund të shkruajnë edhe `outbox` me version 1 dhe payload `{"missionId":"<uuid>","resourceId":"<uuid>"}`. `published_at` mbetet `NULL`. GPS regjistron burimin, aktorin dhe kohët te mostra. Outbox-i përmban sinjale operative pa seri GPS, koordinata, pacient ose përmbajtje klinike. Historia operative shërbehet e kufizuar për personat e autorizuar. Pa një publikues të autorizuar, ngjarjet mbeten në pritje.

## Gjurmueshmëria AM-01 deri AM-24

Provat referojnë skenarët në suite-in e integrimit. Kriteret në kolonën e verifikimit mbulojnë databazën. Rrjedhat e plota në aplikacion varen nga kontratat mobile dhe P02.09. [Testet e ambulancës](../../backend/test/database/ambulance.db-spec.ts).

| ID | Entiteti, operacioni dhe aktori | Kriteri dhe prova | Varësia ose kufiri |
| --- | --- | --- | --- |
| AM-01 | IAM, Care dhe `transactionAs`. Staf aktiv me rol efektiv. | Mosekzekutim me identitet të munguar ose anëtarësi të revokuar. | Hyrja reale, pajisja dhe integrimi Supabase. |
| AM-02 | `shifts`, `activate_shift`, udhëheqësi ose administratori. | Vetëm një turn aktiv pas garës dhe kontroll i ekuipazhit. | Ndërrimi gjatë përgjegjësisë aktive. |
| AM-03 | `vehicles`, `missions`, `vehicle_status`, projeksione RLS. | Statusi dhe misioni shfaqen sipas caktimit. | Dashboard-i mobil. |
| AM-04 | Kërkesat dhe inspektimet, anëtar aktiv. | Dështimi i kontrollit të detyrueshëm bllokon gatishmërinë. | Lista operative e miratuar. |
| AM-05 | `confirm_readiness`, `set_vehicle_state`. | Mirëmbajtja dhe rikuperimi kanë kushte të veçanta. | Rregulla sistemore për mirëmbajtjen. |
| AM-06 | `assign_mission`, `mission_assignments`, dispeçeri. | Vetëm një rezervim konkurrues. | Rasti emergjent dhe shpërndarja e njoftimit P02.09. |
| AM-07 | `advance_mission → ACCEPTED`, udhëheqësi. | Pranimi i dyfishtë ka vetëm një sukses. | Pasqyra e dispeçerisë P02.09. |
| AM-08 | `DECLINED`, arsye dhe caktim historik. | Caktimi lirohet dhe ekuipazhi i mëparshëm humb ekzekutimin. | Rialokimi i rastit nga dispeçeria. |
| AM-09 | `EN_ROUTE_TO_SCENE`, ekuipazhi aktiv. | Nisja kërkon pranim dhe garon në mënyrë të sigurt me anulimin. | Ndërfaqja mobile. |
| AM-10 | `scene_locations`, `read_scene`, burim i atribuuar. | Vendndodhje e panjohur, raport dhe konfirmim të ndarë. | Hartë dhe navigim i jashtëm. |
| AM-11 | `gps_samples`, `eta_estimates`, publikues i caktuar. | Kufij, vonesë, renditje dhe vjetërsi të provuara. | Pajisja reale dhe ofruesi ETA. |
| AM-12 | `AT_SCENE`, konfirmimi i ekuipazhit. | Mostrat dhe raportet lënë gjendjen të pandryshuar. | Paraqitja mobile. |
| AM-13 | `prehospital_encounters`, leja klinike. | Pacient i përkohshëm pa llogari, riprovim pa dublikatë. | Pajtimi i identitetit dhe pranimi në spital. |
| AM-14 | `care_records` me `ASSESSMENT`. | Autori i autorizuar, kohë e vlefshme dhe korrigjim append-only. | Matjet dhe përmbajtja e miratuar. |
| AM-15 | `care_records` me `INTERVENTION`. | Drejtuesi pa detyrë klinike refuzohet. | Katalogu i procedurave dhe detajet. |
| AM-16 | `support_requests`, kërkesë dhe tërheqje. | Dublikatat kufizohen dhe mbështetja aktive bllokon mbylljen pa pacient. | Alokimi dhe përgjigjja P02.09. |
| AM-17 | `destinations`, udhëheqës me leje. | Destinacion aktiv dhe histori revizionesh. | Gatishmëria dhe pranimi i pritësit. |
| AM-18 | `PICKED_UP` dhe `TRANSPORTING`. | Transporti kërkon pacient, destinacion dhe marrje eksplicite. | Pranimi i të dhënave nga spitali pritës. |
| AM-19 | `read_position`, `position_history`, `read_transport`. | Lexim i kufizuar dhe ETA e vjetruar e dallueshme. | Proces monitorimi, sinjale dhe offline mobil. |
| AM-20 | `prearrival_reports.NEARBY`, deklarim i udhëheqësit. | Kontroll i cilësisë së mostrës dhe dublikatave. | Rrezja konfiguruese, marrësi dhe push. |
| AM-21 | `AT_HOSPITAL` për destinacionin aktual. | Refuzon destinacion tjetër dhe ruan dorëzimin si hap veçmas. | Konfirmim nga pala pritëse P02.09. |
| AM-22 | `handovers`, përgatitja dhe dorëzimi. | Vetëm një dorëzim dhe `HANDOVER_PENDING` pas paraqitjes. | Shqyrtimi, pranimi dhe transferimi P02.09. |
| AM-23 | `NO_TRANSPORT`, `RECOVERY_REQUIRED`, inspektim i ri. | Mbyllja bllokohet kur ka pacient ose mbështetje të hapur. | Mbyllja me pacient kërkon dëshmi nga P02.09. |
| AM-24 | `mission_history`, audit me kufij dhe RLS. | Historia ruan provat dhe kufizon lexuesit. | Analitikë dhe raporte ndërspitalore. |

## Regjistri i kërkesave të mbetura

| Gjendja | Kërkesat |
| --- | --- |
| Implementuar | Flota, ekuipazhi, turni, inspektimi, rezervimi, gjendjet e misionit, pacienti i përkohshëm, telemetria sintetike, ETA e deklaruar, mbështetja, paralajmërimi, dorëzimi i dërguesit dhe rikuperimi pa përgjegjësi pacienti. |
| Pjesërisht implementuar | Evidenca klinike ka autor, kohë dhe korrigjim. Përmbajtja klinike mbetet e shtyrë. Outbox-i ruan ngjarje në pritje. Specializimi dhe roli mbulojnë kontekst të brendshëm deri në verifikim real profesional. |
| Shtyrë | Supabase me të dhëna reale, verifikimi dhe pajtimi i identitetit, kontaktet e pacientit dhe kontaktet emergjente, licencat, autorizimi klinik sipas departamentit, delegimi, eskalimet e përsëritura, shënimet e lira, pajtimi i amendamenteve dhe ndjekjes infermierore, rikuperimi pas mbylljes së episodit dhe rihapja. |
| Shtyrë për vizitat | Ofertat e listës së pritjes, QR, përplasjet ndërspitalore ose të pacientit mes ofruesve dhe lidhja automatike vizitë–episod. |
| Bllokuar nga kontratat pasuese | Pranimi nga spitali pritës, autorizimi i ndarjes ndërspitalore, ndërrimi i ekuipazhit me përgjegjësi aktive, GPS nga pajisje reale, navigimi, ETA nga routing, pragjet operative të afërsisë, sinkronizimi offline, politika e ruajtjes së telemetrisë dhe shërbimi i dërgimit. |
| Pa testim real | Integrimi mobil, publikimi i outbox-it, push, GPS me pajisje, operimi emergjent dhe ngarkesa në mjedis real. |

## Skedarët e dorëzimit

- Krijuar migrimi `20261130180000_create_ambulance_foundation/migration.sql`, suite-i `backend/test/database/ambulance.db-spec.ts`, ky dokument dhe specifikimi `emergency-coordination-contract.md`.
- Përditësuar `backend/prisma/schema.prisma` dhe `backend/test/database/postgres-fixture.ts`.
- Zgjeruar pritshmëritë e historikut të migrimit në grupet Hospital, Care, Workflow, Coordination dhe Appointment. Testi i Workflow verifikon edhe indeksin e ri të auditit.
- Shtuar autorizimi P02.08 në `AGENTS.md` dhe lidhjet te `docs/architecture/overview.md` e `backend/prisma/migrations/README.md`.

SHA-256 i migrimit të tetë është `963FD8F2C584B41A95BCDF9AB754F348BE5680BD048D924BAE596AE88630638F`. Të shtatë skedarët paraprakë dhanë të njëjtat SHA-256 para dhe pas P02.08. Varianti inkremental krahasoi edhe historikun e aplikuar në `hospitalflow_meta`, të dhënat e mëparshme dhe ngjarjet e vizitave në outbox.

## Provat e verifikimit

Ekzekutimi përdori PostgreSQL 18.0, Prisma CLI, Client dhe Adapter PG 7.10.1, Node.js 24.22.1 dhe npm 11.19.1. Fixture-i krijoi databaza të reja në loopback me porta të përkohshme, role të ndara dhe të dhëna sintetike. Përpara çdo komande Prisma që lidhet me databazën verifikoi emrin, adresën, portën, versionin dhe rolin e migrimit.

| Komanda | Rezultati | Dalja përfundimtare |
| --- | --- | --- |
| `npm.cmd run build` | Backend i ndërtuar me klientin Prisma | 0 |
| `npm.cmd run lint` | Kontroll i backend-it dhe testeve | 0 |
| `npm.cmd test` dhe `npm.cmd run test:e2e` | 20 unitare dhe 5 E2E | 0 për secilën |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<raport-i-përkohshëm>` | 192 teste. Hospital 23, IAM 40, Org 31, Care 19, Workflow 15, Coordination 18, Appointment 23, Ambulance 23 | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run prisma:generate` | Skema e vlefshme dhe klienti 7.10.1 | 0 për secilën |
| `prisma migrate deploy` brenda fixture-it | Tetë migrime nga zero, kalim nga P02.07, përsëritje dhe rreshta paraprakë të ruajtur | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Pa dallime në strukturën që modelon Prisma. Katalogu dhe testet SQL kontrolluan veçmas RLS, indekset e pjesshme dhe kufizimet. | 0 |
| `Get-FileHash -Algorithm SHA256` | U përputhën të shtatë skedarët paraprakë. Testet krahasuan checksum-et e aplikuara. | 0 |
| `npm.cmd exec -- tsc --noEmit --incremental false` në backend dhe `npm.cmd exec -- tsc --noEmit` në mobile | Kontroll i tipeve | 0 për secilën |
| `npm.cmd run prepare:runtime -- <drejtori-e-përkohshme>`, `npm.cmd ci --omit=dev --offline`, `node --input-type=module` | Artefakti i izoluar instaloi 131 paketa dhe ngarkoi `AmbulanceMissionStatus`, `PrismaClient` dhe `PrismaPg`. | 0 për secilën |
| `npm.cmd audit` dhe `npm.cmd audit --omit=dev` | 0 gjetje në të dyja, kundrejt 0 dhe 0 në baseline | 0 për secilën |
| `git diff --check` dhe `git status --short --branch` | Dega `feature/hospitalflow-one-architecture`, në pemën lokale me punën paraprake | 0 për secilën |

Gjithsej kaluan **217 teste**, me **194 ekzistuese dhe 23 të reja**. Ekzekutimi i databazës zgjati 185.76 s. Suite-i i ambulancës zgjati 62.85 s. Trupat e testeve morën 5.68 s dhe rreth 57.17 s i përkisnin përgatitjes së fixture-it, migrimeve dhe mbylljes. Kufijtë e kohës dhe paralelizmi mbetën ata të baseline-it.

Kontrollet fillestare gjetën kolona opsionale të pamodeluara. Pasi u shtuan fushat nullable, schema dhe `migrate diff` përputhën strukturën. Katër prova të transportit ekspozuan argumentin e munguar të misionit në helper-in e testit. Pas korrigjimit kaluan të 23 provat e ambulancës. Ekzekutimi i parë i plotë dha 191 të kaluara dhe një dështim në listën historike të indekseve Workflow. Lista u zgjerua me `workflow_events_ambulance_mission_idx` dhe ekzekutimi përfundimtar kaloi 192 nga 192.

Katalogu i verifikuar kaloi nga 48 në 70 tabela domeni, nga 86 në 111 leje dhe nga 235 në 321 lidhje rol–leje. Numri i roleve mbeti 23. Testet me runtime pa pronësi dhe pa `BYPASSRLS` konfirmuan mohimin ndërspitalor. Garat e rezervimit, aktivizimit të turnit, pranimit, anulimit dhe destinacionit u serializuan. Auditimi, outbox-i dhe idempotenca u tërhoqën bashkë me mutacionin në provën e rollback-ut. Migrimi dhe validimi i sjelljes përdorën vetëm PostgreSQL të izoluar.
