# P11.01 — Flota, ekuipazhet, turnet, gatishmëria dhe misionet e ambulancës

P11.01 ka statusin **PASS** në fushëveprimin e autorizuar lokal, me 20 kritere të verifikuara dhe 1 192 teste të kaluara. Paketa ekspozon 35 operacione nën `/api/v1/hospitals/ambulances`. PostgreSQL ruan autoritetin mbi mjetin, anëtarësinë, turnin, inspektimin, rezervimin dhe misionin. Modulimi NestJS përdor `HospitalContextService`, `ContextualOperationService` dhe rolin `hospitalflow_runtime`. [Moduli](../../backend/src/modules/ambulance-management/ambulance-management.module.ts) · [OpenAPI](openapi.json)

## Inventari HTTP dhe SQL

Rrugët janë relative ndaj `/api/v1/hospitals/ambulances`. Rutinat gjenden te `hospitalflow_ambulance`. Leximet përdorin rendin zbritës të një kohe të qëndrueshme dhe UUID-së, maksimumin 100 në HTTP dhe deri 101 rreshta në SQL për përcaktimin e faqes tjetër. Kursori i nënshkruar lidhet me koleksionin, spitalin, subjektin, anëtarësinë, rendin dhe filtrat. Detajet pranojnë vetëm parametrat që shënon OpenAPI.

| HTTP | Rutina PostgreSQL | Leja efektive | Kufiri kontekstual |
| --- | --- | --- | --- |
| GET `fleet-types` | `read_management_types` | `ambulance.fleet.read` | leje spitalore e flotës ose ekuipazh i lidhur |
| GET `vehicles` | `read_management_vehicles` | `ambulance.fleet.read` | spitali, filtra tipi, pensionimi dhe disponueshmëria efektive |
| GET `vehicles/{vehicleId}` | `read_management_vehicles` | `ambulance.fleet.read` | supervizor ose ekuipazh në turnin aktiv të mjetit |
| GET `vehicles/{vehicleId}/history` | `read_management_history` | `ambulance.fleet.read` | leje e mjetit dhe vetëm ngjarje të lejuara |
| GET `personnel/me` | `read_management_own_personnel` | `ambulance.crew.operate` | stafi i vetë identitetit të verifikuar |
| GET `personnel` | `read_management_personnel` | `ambulance.crew.manage` | administrator dhe kualifikim operacional i stafit |
| GET `crews` | `read_management_crews` | `ambulance.crew.manage` ose `ambulance.crew.operate` | administrator ose anëtar i autorizuar i ekuipazhit |
| GET `crews/{crewId}/members` | `read_management_members` | `ambulance.crew.manage` ose `ambulance.crew.operate` | kontekst i ekuipazhit, historia e plotë vetëm për administratorin |
| GET `shifts` | `read_management_shifts` | `ambulance.fleet.read` | administrator, dispatcher ose ekuipazh me marrëdhënien përkatëse |
| GET `shifts/{shiftId}` | `read_management_shifts` | `ambulance.fleet.read` | i njëjti kufi me listën e turneve |
| GET `shifts/{shiftId}/checklist` | `read_management_checklist` | `ambulance.equipment.inspect` | ekuipazh aktual dhe turn aktiv |
| GET `shifts/{shiftId}/inspections` | `read_management_inspections` | `ambulance.equipment.inspect` | ekuipazh aktual që ka marrë pjesë në inspektim |
| GET `shifts/{shiftId}/inspections/{inspectionId}/items` | `read_management_inspection_items` | `ambulance.equipment.inspect` | i njëjti kufi dhe përputhje e inspektimit me turnin |
| GET `missions` | `read_management_missions` | `ambulance.mission.read.assigned` ose `ambulance.history.read` | dispatcher krijues, ekuipazh aktiv ose histori e lejuar |
| GET `missions/{missionId}` | `read_management_missions` | `ambulance.mission.read.assigned` ose `ambulance.history.read` | kontrolli kanonik i qasjes te misioni |
| GET `missions/{missionId}/history` | `read_management_history` | `ambulance.history.read` | qasja kanonike dhe leje e historikut, me listë të kufizuar ngjarjesh |

Çdo komandë merr `Idempotency-Key` UUID. Versioni është numër i plotë jonegativ dhe i detyrueshëm në operacionet që e përdorin. Një përgjigje e suksesshme jep identifikuesin e rezultatit dhe `meta.requestId`. Të gjitha përgjigjet e API-së përdorin `X-Request-Id` dhe `Cache-Control: no-store`.

| HTTP | Rutina PostgreSQL dhe delegimi | Leja efektive | Konteksti | Pretendimi native dhe versioni |
| --- | --- | --- | --- | --- |
| POST `fleet-types` | `create_fleet_type` | `ambulance.fleet.manage` | katalogu i spitalit | `amb_create_fleet_type` |
| POST `fleet-types/{typeId}/requirements` | `create_requirement` | `ambulance.fleet.manage` | tip në spital i pranueshëm nga kontrata native | `amb_create_requirement` |
| POST `vehicles` | `register_vehicle` | `ambulance.fleet.manage` | tip aktiv i spitalit | `amb_register_vehicle` |
| POST `vehicles/{vehicleId}/maintenance` | `set_vehicle_state` | `ambulance.fleet.manage` | pa turn aktiv, vetëm mirëmbajtje dhe jashtë detyrës | `amb_vehicle_state` · version mjeti |
| POST `vehicles/{vehicleId}/operational-restriction` | `set_management_restriction` → `set_vehicle_state` | `ambulance.availability.manage` | administrator ose udhëheqës në turn, pa rikuperim | `amb_vehicle_state` · version mjeti |
| POST `vehicles/{vehicleId}/retire` | `retire_vehicle` | `ambulance.fleet.manage` | mjet jashtë detyrës, pa humbje historie | `amb_vehicle_retire` · version mjeti |
| POST `crews` | `register_crew` | `ambulance.crew.manage` | katalogu i ekuipazheve në spital | `amb_register_crew` |
| POST `crews/{crewId}/members` | `set_crew_member` | `ambulance.crew.manage` | staf i kualifikuar, pa konflikt personeli dhe pa turn të hapur | `amb_crew_member` |
| POST `crews/{crewId}/retire` | `retire_catalog` → `retire_catalog('CREW')` | `ambulance.crew.manage` | ekuipazh pa anëtarë aktivë | `amb_catalog_retire` |
| POST `shifts` | `activate_shift` | `ambulance.shift.manage` | administrator ose udhëheqës, ekuipazh i pranueshëm dhe mjet jashtë detyrës | `amb_shift_open` · version mjeti |
| POST `shifts/{shiftId}/complete` | `complete_management_shift` → `complete_shift` | `ambulance.shift.manage` | administrator ose udhëheqës, pa përgjegjësi aktive dhe pa rikuperim | `amb_shift_close` · version mjeti |
| POST `shifts/{shiftId}/inspections` | `inspect_management_shift` → `record_inspection` | `ambulance.equipment.inspect` | ekuipazh i turnit, prova për flotën dhe versionin e mjetit | `amb_inspection` · version mjeti |
| POST `shifts/{shiftId}/readiness` | `confirm_management_readiness` → `confirm_readiness` | `ambulance.readiness.confirm` | udhëheqës, kontroll i të gjitha parakushteve dhe pa rikuperim | `amb_readiness` · version mjeti |
| POST `missions` | `assign_mission` | `ambulance.mission.assign` | dispatcher, turn dhe mjet i gatshëm, pa futje rasti Emergency | `amb_mission_assign` |
| POST `missions/{missionId}/reassign` | `reassign_management_mission` → `reassign_mission` | `ambulance.mission.assign` | dispatcher krijues, para pranimit dhe pa lidhje Emergency | `amb_mission_reassign` · version misioni |
| POST `missions/{missionId}/accept` | `advance_mission` → `ACCEPTED` | `ambulance.mission.respond` | udhëheqës i rezervimit të vlefshëm | `amb_mission_advance` · version misioni |
| POST `missions/{missionId}/decline` | `advance_mission` → `DECLINED` | `ambulance.mission.respond` | udhëheqës, arsye e strukturuar dhe lirimi i rezervimit | `amb_mission_advance` · version misioni |
| POST `missions/{missionId}/depart` | `advance_mission` → `EN_ROUTE_TO_SCENE` | `ambulance.mission.execute` | ekuipazhi aktual, vetëm pas pranimit | `amb_mission_advance` · version misioni |
| POST `missions/{missionId}/cancel` | `cancel_management_mission` → `advance_mission('CANCELLED')` | `ambulance.mission.assign` | dispatcher krijues dhe mision autonom në fazë të lejueshme | `amb_mission_advance` · version misioni |

## Lifecycle dhe autorizimi

- Regjistrimi krijon mjetin jashtë detyrës. Kodi, emërtimi dhe tipi janë fusha të identitetit të regjistrit native. Ndryshimet operative kalojnë nëpër mirëmbajtje, kufizim, riinspektim, ose pensionim pa fshirje. Lista kthen disponueshmërinë efektive duke zbatuar të njëjtin kontroll `ready` të raportimit native.
- Statusi i personelit përfshin vetëm identifikuesin e stafit, kodin, rolet me leje efektive të ambulancës, përshtatshmërinë si shofer ose klinicist dhe caktimin aktual. Përbërja dhe udhëheqësi vlerësohen nga funksionet native dhe regjistri Care. Leja operative nga IAM nuk shërben si certifikim profesional.
- Hapja dhe aktivizimi krijojnë një interval të vetëm me kohën e databazës. Mbyllja e cakton fundin dhe ruan historikun. API jep timestamp UTC me milisekonda dhe zonën IANA të konfiguruar aktualisht te spitali. Aktivizimi nuk planifikon turne të ardhshme dhe skema nuk ruan snapshot të zonës historike. Uniciteti kontrollon turnin aktual sipas mjetit dhe ekuipazhit.
- Shoferi ose klinicisti i autorizuar regjistron `cleaned`, `restocked` dhe rezultatet për kërkesat e tipit të ambulancës. Artikujt e pambuluar shënohen `MISSING`. Udhëheqësi verifikon gatishmërinë përmes `confirm_readiness`. Kërkohen turn aktiv, ekuipazh i vlefshëm, inspektim pas kufirit të fundit, dy attestimet dhe kalimi i të gjitha kërkesave të detyrueshme. Përfundimi i punës Hygiene ka lifecycle të pavarur.
- Dispatcher-i krijon dhe rezervon një mision autonom në një transaksion. Ricaktimi zëvendëson një rezervim vetëm në fazën native të lejueshme. Ekuipazhi pranon ose refuzon me udhëheqësin. Anëtari i caktuar me leje ekzekutimi mund të niset pas pranimit. Misionet që lidhen te një rast ruhen nën autoritetin e disponimit të Emergency për ricaktim dhe anulim.
- Kyçja e revision-it operacional për spitalin respekton të njëjtin rend si rishikimet native dhe lidhja e rastit Emergency. Indekset unike mbrojnë caktimin e hapur të një mjeti dhe një misioni. Versioni i vjetruar kthen `EXPECTED_VERSION_CONFLICT`. Konflikti i gjendjes përdor `BUSINESS_STATE_CONFLICT`. Mungesa e lejes efektive jep 403 dhe qasja kontekstuale jashtë autorizimit jep 404. API mbështetet te pretendimi native për riprovën e autorizuar dhe nuk riprovon vetë një rezultat commit-i të panjohur.
- Auditimi native përfshin operacionet e flotës, ekuipazhit, turnit, inspektimit dhe misionit. Ngjarjet e fazës dhe rezervimit të misionit që publikohen në outbox ndajnë transaksionin me mutacionet. Historiku HTTP jep vetëm llojin, identifikuesin dhe kohën e ngjarjeve të lejuara, pa përmbajtjen e tyre të brendshme.

## Migrimi dhe inventari

Migrimi 29 `20261206111500_integrate_ambulance_fleet_crew_mission_contracts` përdor SHA-256 `f511b692413089a23ea7f90937a8390f4a81765a89cec675eba7406a15fe8f68`. Te migrimi 28, roli i kufizuar mori SQLSTATE 42501 për dhjetë leximet direkte të nevojshme për lidhjen e flotës, ekuipazhit, turnit, inspektimit, misionit, auditit dhe rastit Emergency. Rutinat native të statusit dhe checklistës ekzistonin dhe nuk ofronin inventar me kursore për shërbimet e reja. `advance_mission` dhe `reassign_mission` ishin të disponueshme për konsumatorët native, prandaj API-ja e re përdor porta të veçanta për direktivat e dispatcher-it dhe rikuperimin. Migrimi shton 12 projeksione, gjashtë hyrje komandash dhe katër funksione private. [Prova në P10](../../backend/test/database/ambulance-runtime-baseline.db-spec.ts) · [Migrimi SQL](../../backend/prisma/migrations/20261206111500_integrate_ambulance_fleet_crew_mission_contracts/migration.sql)

| Inventari | P10 | P11.01 |
| --- | ---: | ---: |
| Operacione HTTP | 152 | 187 |
| Rrugë OpenAPI | 134 | 162 |
| Migrime | 28 | 29 |
| Skema | 17 | 17 |
| Tabela të mbrojtura me RLS | 247 | 247 |
| Politika RLS | 263 | 263 |
| Çelësa të huaj | 634 | 634 |
| Kufizime të tjera | 3 159 | 3 159 |
| Indekse | 849 | 849 |
| Role, leje, hartëzime | 23 / 340 / 778 | 23 / 340 / 778 |
| Rutina runtime, identity sync, worker | 451 / 5 / 9 | 469 / 5 / 9 |
| Lidhje transaksionale të inspektuara | 92 | 127 |

Migrimi përdor `SECURITY DEFINER` me `search_path = pg_catalog, pg_temp` vetëm për hyrjet e kufizuara. `PUBLIC`, `anon`, `authenticated`, identity sync dhe notification worker ruhen jashtë granteve të reja. Nuk shtohen tabela, politika, leje, role apo grante leximi mbi të dhënat. [Manifesti i katalogut](database-operation-manifest.json) · [Validimi i katalogut](../../backend/test/database/database-integration.db-spec.ts)

## Kërkesat origjinale

Formulimet AM-01–AM-24 vijnë nga katalogu origjinal i P02.08 për Ambulance Management. Identifikuesit AMB-FLEET-01–20 janë kriteret e pranimit inxhinierik të P11.01.

| Kërkesa e P02.08 | Fushëveprimi | Lidhja faktike |
| --- | --- | --- |
| AM-01 — Ambulance Crew Authentication and Identification. | P11.01 | Autentikimi ekzistues dhe GET /personnel/me me marrëdhënien e stafit. |
| AM-02 — Activate Ambulance Shift. | P11.01 | POST /shifts hap turnin aktual vetëm kur plotësohen kushtet. |
| AM-03 — View Ambulance Dashboard. | P11.01 | Projeksionet API të personelit, flotës, turnit dhe misionit furnizojnë pamjet operative. |
| AM-04 — Verify Ambulance Equipment. | P11.01 | Checklistë, inspektim dhe rezultate të inspektimit. |
| AM-05 — Manage Ambulance Availability. | P11.01 | Gatishmëria, kufizimi operativ dhe mirëmbajtja sipas lifecycle-it. |
| AM-06 — Receive Emergency Mission. | P11.01 / P12 | Lista e caktimeve dhe detaji për ekuipazhin, krijimi i rastit Dispatch është P12. |
| AM-07 — Accept Emergency Mission. | P11.01 | Pranimi nga udhëheqësi i caktuar, përfshirë misionet që Emergency i ka lidhur. |
| AM-08 — Reject or Report Inability to Accept Mission. | P11.01 | Refuzimi me arsye operative të kontrolluar. |
| AM-09 — Start Emergency Mission. | P11.01 | Nisja EN_ROUTE_TO_SCENE pas pranimit. |
| AM-10 — Navigate to Emergency Location. | P11.02 | Kontrata e vendndodhjes me autorizim aktual, navigatori është vendim i mëvonshëm. |
| AM-11 — Share Ambulance GPS Location and ETA. | P11.02 | GPS dhe ETA me autorizimin e misionit. |
| AM-12 — Confirm Arrival at Emergency Scene. | P11.02 | Konfirmimi i mbërritjes përmes operacionit native. |
| AM-13 — Register Patient Encounter. | P11.02 | Episodi paraspitalor i lidhur me regjistrin Care. |
| AM-14 — Record Prehospital Patient Assessment. | P11.02 | Regjistrimi i provës paraspitalore. |
| AM-15 — Record Authorized Prehospital Interventions. | P11.02 | Ndërhyrjet sipas kontratave të autorizuara. |
| AM-16 — Request Additional Emergency Support. | P11.02 / P12 | Kërkesa nga ekuipazhi dhe koordinimi nga Dispatch sipas kompetencave përkatëse. |
| AM-17 — Confirm Receiving Hospital. | P11.02 / P12 | Destinacioni aktiv dhe pranimi i koordinuar. |
| AM-18 — Confirm Patient Pickup and Start Transport. | P11.02 | Marrja, përgjegjësia dhe transporti me kontrolle të veçanta. |
| AM-19 — Monitor Patient Transport. | P11.02 | Lexime të autorizuara gjatë transportit. |
| AM-20 — Send I'm Nearby Notification. | P11.02 | Njoftimi i minimizuar dhe autorizimi i marrësit. |
| AM-21 — Confirm Arrival at Hospital. | P11.02 | Arritja për destinacionin aktiv. |
| AM-22 — Perform Patient Handover. | P11.02 / P12 | Dëshmia, pranimi i marrësit dhe transferimi i përgjegjësisë. |
| AM-23 — Complete Mission and Restore Ambulance Readiness. | P11.02 | Përfundimi dhe rikuperimi pas detyrimeve. Gatishmëria fillestare është AM-04/05. |
| AM-24 — Review Ambulance Mission History and Analytics. | P11.01 / P11.02 | Historiku operativ fillestar është aktiv. Pamjet e fazave pasuese dhe analitika mbeten për fushëveprim të veçantë. |

## Matrica e pranimit inxhinierik

Kodet A–G i referohen rasteve me emër në testin HTTP/PostgreSQL P11.01. Kontrolluesit, shërbimet dhe SQL-ja për secilin kriter gjenden te inventari i operacioneve. Rastet API provojnë si NestJS nga burimi, ashtu edhe artefaktin e kompiluar kur aktivizohet `HOSPITALFLOW_P1101_RUNTIME_ARTIFACT`. [Rastet A–G](../../backend/test/database/ambulance-management.db-spec.ts) · [HTTP E2E](../../backend/test/ambulance-management.e2e-spec.ts) · [Provat e kontratave](../../backend/src/modules/ambulance-management/ambulance-contracts.spec.ts)

| Kriteri | Implementimi dhe HTTP | Kontrata SQL | Leja dhe konteksti | Prova pozitive | Prova negative | Garancia | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AMB-FLEET-01 — Production Ambulance Management module. | Moduli i regjistruar në AppModule, të gjitha operacionet më poshtë | 16 lexime dhe 19 komanda, me adapterët e tabelës | Sipas operacionit, HTTP dhe PostgreSQL verifikojnë të njëjtin spital | Inventari E2E me leje dhe prova për çdo operacion | E2E refuzon pa autentikim, pa anëtarësi dhe pa leje | Klient runtime në transaksion me kontekst të besuar | PASS | Vetëm API-ja e P11.01 dhe konteksti i besuar ekzistues. |
| AMB-FLEET-02 — Authorized ambulance registration and fleet management. | GET dhe POST /vehicles, GET dhe POST /fleet-types | read_management_vehicles, read_management_types, register_vehicle, create_fleet_type | fleet.read sipas mjetit, fleet.manage për regjistrimin dhe tipin aktiv | A krijon tip dhe mjet në OFF_DUTY, lexim i autorizuar | E refuzon ID të një spitali tjetër | Referenca të lidhura me spitalin dhe idempotencë native | PASS | Kodi, etiketa dhe tipi i një mjeti të regjistruar ruhen si identitet native. |
| AMB-FLEET-03 — Vehicle lifecycle and operational restrictions. | POST /vehicles/{vehicleId}/maintenance, /operational-restriction dhe /retire | set_vehicle_state, set_management_restriction, retire_vehicle | fleet.manage ose availability.manage, administrator ose udhëheqës në turn për kufizimin | A provon mirëmbajtjen dhe pensionimin, B kufizimin dhe riinspektimin | A refuzon mjetin në turn dhe versionin e vjetër, G mbron rikuperimin | Kalime fikse dhe krahasim i versionit të mjetit, audit i regjistrimit dhe pensionimit | PASS | Rikuperimi pas misionit i përket P11.02. |
| AMB-FLEET-04 — Authorized fleet retrieval and history. | GET /vehicles, /vehicles/{vehicleId}, /vehicles/{vehicleId}/history | read_management_vehicles, read_management_history(VEHICLE), ready | fleet.read dhe can_read_vehicle, misioni aktual sipas can_read_mission | A verifikon filtrat dhe historikun pas pensionimit | E refuzon mjetin e palidhur dhe cursor të një aktori, spitali ose filtri tjetër | Kufizim në nivel SQL dhe kontroll i qasjes për çdo faqe | PASS | Historiku i flotës ekspozon ngjarje të kufizuara operative. |
| AMB-FLEET-05 — Authorized driver and paramedic context. | GET /personnel/me dhe GET /personnel | read_management_own_personnel, read_management_personnel, duty_permission | crew.operate për vetveten dhe crew.manage për administratorin, staf aktiv dhe leje e rolit efektiv | A dallon AMBULANCE_DRIVER dhe PARAMEDIC dhe tregon ekuipazhin e turnin aktual | A përjashton staf joaktiv, E refuzon drejtorinë për shoferin | Projeksioni i rolit operacional, pa kontaktet ose identifikuesit e autentikimit | PASS | Kualifikimi dokumenton lejet e rolit, pa deklaruar licencë profesionale. |
| AMB-FLEET-06 — Crew composition and personnel eligibility. | GET /crews, GET /crews/{crewId}/members, POST /crews/{crewId}/members | read_management_crews, read_management_members, set_crew_member, crew_is_eligible | crew.manage për ndryshim dhe crew.operate për lexim të ekuipazhit të vet | A regjistron shofer dhe udhëheqës klinik, verifikon përbërjen | A refuzon staf joaktiv, rol të papërshtatshëm dhe turn pa udhëheqës | Stafi dhe lejet e Care/IAM dhe përbërja native | PASS | Përbërja përdor rregullat e miratuara në P02.08. |
| AMB-FLEET-07 — Crew assignment and responsibility integrity. | POST /crews/{crewId}/members, /retire dhe GET /crews/{crewId}/members?state=HISTORY | set_crew_member, retire_catalog(CREW), read_management_members | crew.manage për ndryshim, shfaqje e anëtarit vetëm në kontekst të lejuar | A largon anëtarët pasi mbyllet turni dhe ruan kohën e anëtarësimit | A refuzon dy ekuipazhe aktive për të njëjtin staf, ndryshimin në turn dhe qasjen pas largimit | Indekse unike ekzistuese për staf dhe udhëheqës aktiv, histori pa fshirje | PASS | Historiku i të gjithë anëtarëve përmban vetëm të dhëna të stafit të nevojshme për administratorin. |
| AMB-FLEET-08 — Authorized shift management. | GET dhe POST /shifts, GET /shifts/{shiftId} | read_management_shifts, activate_shift | fleet.read për lexim dhe shift.manage nga administratori ose udhëheqësi aktual | A verifikon mjetin, ekuipazhin, Europe/Berlin dhe përputhjen UTC me kolonën e ruajtur | E refuzon turn të huaj dhe A përbërje jo të plotë | Hapje atomike me kohën e PostgreSQL dhe version mjeti | PASS | Turnet hapen në kohë reale. Planifikimi i turneve të ardhshme mbetet i veçantë. |
| AMB-FLEET-09 — Shift activation, closure and conflict protection. | POST /shifts dhe POST /shifts/{shiftId}/complete | activate_shift, complete_management_shift → complete_shift | shift.manage dhe shift_scope me spital dhe ekuipazh të autorizuar | A mbyll turnin pa përgjegjësi dhe lexon historikun | D përplasje e hapjeve, C refuzon mbylljen me mision, G me rikuperim | Kyçja e revisions dhe indekset unike të mjeteve e ekuipazheve aktive | PASS | Mbyllja e turnit gjatë rikuperimit vazhdon te lifecycle-i përkatës. |
| AMB-FLEET-10 — Authorized readiness checklist and inspection. | GET /shifts/{shiftId}/checklist, GET dhe POST /shifts/{shiftId}/inspections, GET /shifts/{shiftId}/inspections/{inspectionId}/items | read_management_checklist, read_management_inspections, read_management_inspection_items, inspect_management_shift → record_inspection | equipment.inspect dhe anëtarësi efektive, turn aktiv për checklistën dhe përputhje me turnin për provën | B lexon faqet dhe regjistron prova PASS e MISSING të ruajtura | B refuzon kërkesën e panjohur, E ekuipazhin e palidhur | Inspektimi dhe rezultatet ruhen në një transaksion me version të mjetit | PASS | Historiku i inspektimit kufizohet te ekuipazhi me marrëdhënie aktuale dhe kohore. |
| AMB-FLEET-11 — Mandatory cleaning and restocking evidence. | POST /shifts/{shiftId}/inspections dhe /readiness, GET /shifts/{shiftId}/inspections | record_inspection, confirm_readiness, ready | equipment.inspect për deklarim, readiness.confirm nga udhëheqësi | B ruan të dy deklarimet dhe provon se inspektimi me to dhe PASS kalon | B refuzon pastrim ose rimbushje të paplotë, G provon përfundimin e P10 pa ndryshim të gatishmërisë | Dëshmi operative me autorësi native dhe pa certifikim fizik | PASS | Dëshmitë janë deklarime operative. Procedurat fizike kërkojnë verifikim të veçantë. |
| AMB-FLEET-12 — Authoritative ambulance readiness determination. | POST /shifts/{shiftId}/readiness dhe GET /vehicles/{vehicleId} | confirm_management_readiness → confirm_readiness, ready, read_management_vehicles | readiness.confirm në turn, fleet.read në kontekst të mjetit | B konfirmon AVAILABLE pas inspektimit të vlefshëm | B refuzon pa provë, me MISSING dhe pas kthimit në INSPECTION_REQUIRED, G refuzon rikuperimin | Rregullat e gatishmërisë llogariten në SQL, kufiri i P11.02 mbrohet nën kyçje | PASS | Konfirmimi i kësaj API-je mbulon gatishmërinë fillestare. |
| AMB-FLEET-13 — Authorized mission creation and retrieval. | GET dhe POST /missions, GET /missions/{missionId} | assign_mission, read_management_missions, can_read_mission | mission.assign dhe krijues dispatcher, leximi sipas caktimit ose historikut | C krijon e lexon caktimin fillestar të autorizuar | E kufizon dispatcher tjetër, G ruan autoritetin e rastit Emergency | Krijimi dhe rezervimi në transaksion, pa caktim pacienti | PASS | Intake i rastit Emergency dhe lidhja me rastin mbeten kontrata të Emergency dhe P12. |
| AMB-FLEET-14 — Vehicle and crew mission reservation. | POST /missions, /missions/{missionId}/reassign dhe /cancel | assign_mission, reassign_management_mission, cancel_management_mission, reserve_shift | mission.assign dhe dispatcher krijues, turn i pranueshëm dhe mision autonom për ricaktim ose anulim | C pranon rezervimin RESERVED, F transferon rezervimin e një mjeti te tjetri | D refuzon rezervimin konkurrues, F ruan rezervimin origjinal kur ricaktimi dështon | Kyçje dhe indekse unike native për rezervimin aktiv | PASS | Rezervimi mbulon mjetin dhe ekuipazhin përmes turnit ekzistues. |
| AMB-FLEET-15 — Authorized mission assignment and acceptance. | POST /missions dhe /missions/{missionId}/accept | assign_mission, advance_mission(ACCEPTED) | mission.assign për dispatcher dhe mission.respond për udhëheqësin e ekuipazhit të caktuar | C demonstron ASSIGNED → ACCEPTED dhe G të njëjtën për mision të lidhur | C shoferi dhe E ekuipazhi tjetër refuzohen | Autorizim rishikohet pas kyçjes dhe rezervimi valid kontrollohet para pranimit | PASS | Pranimi kryhet nga udhëheqësi. Shoferi vepron brenda lejes së ekzekutimit. |
| AMB-FLEET-16 — Supported initial mission lifecycle integrity. | POST /missions/{missionId}/accept, /decline, /depart, /cancel dhe GET /missions/{missionId}/history | advance_mission, cancel_management_mission dhe read_management_history(MISSION) | mission.respond, mission.execute ose mission.assign, sipas fazës, caktimit dhe pronarit | C niset pas pranimit, F refuzon misionin me arsye dhe liron rezervimin, G lejon ekuipazhin e autorizuar | C refuzon nisje para pranimit dhe anulim pas nisjes, G mbron kujdestarinë | Faza fikse, shkaqe të kufizuara dhe audit/outbox native për fazat | PASS | Mbërritja dhe fazat pas nisjes i përkasin P11.02. |
| AMB-FLEET-17 — Concurrent allocation and version-conflict protection. | POST /shifts, POST /missions, /missions/{missionId}/reassign dhe /accept | activate_shift, assign_mission, reassign_mission, advance_mission | shift.manage, mission.assign dhe mission.respond, lidhje aktuale të burimit | D fitues i vetëm për turn e mision, F kalim pas ndryshimit të vlefshëm | F konflikte versioni, rezervim i zënë dhe caktim i vjetër, G garë me link_mission | Kyçje sipas spitalit dhe indekse unike, konflikt i trajtuar si 409 | PASS | Konfliktet kthehen te klienti me kodet e përcaktuara. |
| AMB-FLEET-18 — Contextual authorization, privacy and hospital isolation. | Të gjitha operacionet nën /api/v1/hospitals/ambulances | can_read_vehicle, can_read_mission, duty_permission, crew_has_actor dhe autorizimet e rutinave | IAM efektiv dhe kontekst i qartë i spitalit, ekuipazhit ose dispatcher-it | E faqet e lejuara dhe projeksionet e kufizuara, A profili i vet | E zëvendësim spitali, kursori i huaj, revokim gjatë operacionit dhe para riprovës | ACL të kufizuara, kontrolle në transaksion dhe pa identitete të palidhura | PASS | RLS dhe autorizimi u provuan me identitete sintetike. |
| AMB-FLEET-19 — Transactional, idempotency, audit and cross-domain integrity. | POST /missions dhe operacionet e lifecycle-it, ripërdorimi i rrugëve P10 | claim/retain_result, event/outbox, guard-et e Emergency dhe rikuperimit | Leja efektive dhe konteksti verifikohen në thirrje dhe riprovë | F riprovë me të njëjtin ID, G misioni dhe Hygiene ruajnë përgjegjësitë | F rollback kur dështon outbox dhe konflikt i çelësit, G refuzon anulimin me kujdestari | Efektet, auditimi, outbox dhe idempotenca në të njëjtin transaksion, pa riprovë automatike | PASS | Rutina e dispatcher-it për rastet Emergency qëndron te autoriteti përkatës. |
| AMB-FLEET-20 — Production API, OpenAPI, complete regression and P11.02 handoff. | Artefakti runtime, të gjitha 35 operacionet, /health dhe /health/ready | Të 35 lidhjet HTTP–SQL dhe manifesti PostgreSQL | Sipas operacionit, rol runtime, autentikim sintetik HTTPS dhe DB e izoluar | Regjistri më poshtë për artefaktin, OpenAPI dhe regresionin | Izolimi i rrugëve dhe kontrolli i readiness gjatë ndërprerjes | Bajtet e migrimeve dhe kontratat e mëparshme verifikohen nga inventarët | PASS | Përdorimi klinik dhe publikimi kërkojnë miratim dhe validim të veçantë. |

## Kufizimet dhe dorëzimi për P11.02

- P11.01 përdor `hospitalflow_ambulance.missions.id`, caktimin aktiv në `mission_assignments`, gjendjen dhe versionin native. P11.02 duhet t'i përdorë të njëjtat identitete edhe për vendndodhjen, ETA, episodin paraspitalor dhe destinacionin.
- Publikimi dhe leximi i GPS kërkojnë autoritet aktual mbi misionin, lejet `ambulance.location.publish` dhe `ambulance.location.read`, dhe validimin native të mostrës e të kohës. Kontratat ekzistuese janë `publish_position`, `read_position`, `position_history` dhe `set_eta`.
- Mbërritja në skenë, episodi, destinacioni, marrja, transporti dhe mbërritja në spital kërkojnë adapterë për fazat individuale të `advance_mission` dhe kontratat `record_scene`, `register_encounter` e `set_destination`. Nisja P11.01 ruan vetëm fazën `EN_ROUTE_TO_SCENE`.
- Dorëzimi varet nga `prepare_handover`, `submit_handover`, konfirmimi i marrësit me `hospitalflow_emergency.accept_handover` dhe transferimi i përgjegjësisë i regjistruar në Emergency. Mbyllja finale përmes `hospitalflow_emergency.complete_transport` varet nga prova e transferimit dhe zgjidhja e obligimeve të mbështetjes. Rikuperimi kërkon kalimin native nga `RECOVERY_REQUIRED` me dëshmitë përkatëse. P11.01 ruan këtë gjendje për P11.02.
- Vazhdon të vlejë kufizimi për ndryshimet e metadatave të flotës, planifikimin e turneve të ardhshme dhe analitikën. Vendimmarrja Dispatch e rasteve Emergency i përket P12. Pranimi klinik, certifikimi i ambulancave, pajisjet fizike dhe verifikimi në Supabase real kërkojnë autorizim dhe prova të veçanta.

## Regjistri i validimit

Provat u nisën nga workspace-i lokal me PostgreSQL 18 në loopback, identitete sintetike dhe pa të dhëna reale. Për raportet Vitest u përdorën deklaruesit `--reporter=default --reporter=json --outputFile.json=<rruga-e-raportit>`. Rruga e punës ishte `backend/` për komandat e backend-it dhe `mobile/` për TypeScript-in mobil.

| Kontrolli | Komanda | Kodi | Prova |
| --- | --- | ---: | --- |
| Build dhe gjenerimi Prisma | `npm.cmd run openapi:generate` me `npm run build`, `npm run prisma:generate` dhe `nest build` në hapat e paketës | 0 | Prisma Client 7.10.1 dhe OpenAPI i prodhimit u krijuan. |
| Prisma validate | `npm.cmd run prisma:validate` | 0 | Prisma e verifikoi `prisma/schema.prisma`. |
| TypeScript dhe lint | `.\node_modules\.bin\tsc.cmd --noEmit --project tsconfig.json` dhe `npm.cmd run lint` | 0, 0 | Kontrolli statik dhe lint përfshinë shërbimet dhe testet e reja. |
| Mobile TypeScript | `.\node_modules\.bin\tsc.cmd --noEmit` | 0 | Skedarët mobilë u ruajtën bajt për bajt. |
| Unit i plotë | `.\node_modules\.bin\vitest.cmd run` | 0 | 266 kaluan, përfshirë 260 rastet e P10. |
| HTTP E2E i plotë | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --maxWorkers=2` | 0 | 238 kaluan, përfshirë 233 rastet e P10. |
| PostgreSQL i plotë | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts` | 0 | 688 kaluan, përfshirë 670 rastet e P10. 29 skedarë testues PostgreSQL. |
| Migrimet dhe diff | `prisma migrate deploy`, `prisma migrate deploy --config <staged-config>` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda fixture-it | 0 | Vendosja nga zero, përditësimi mbi P10 të populluar, përsëritja pa migrime në pritje dhe diff-i kaluan. |
| OpenAPI 3.1.2 | `node scripts/openapi.mjs validate` dhe `node scripts/openapi.mjs check` | 0, 0 | Inventari përputhet me DTO-të, lejet dhe rrugët NestJS. Krahasimi ruajti 152 kontratat dhe komponentët e P10. |
| IAM dhe lidhjet | `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0, 0 | 127 lidhje, përfshirë 35 të P11.01. |
| Paketa runtime | `npm.cmd run prepare:runtime -- <artifact-verified>` dhe `npm.cmd --prefix <artifact-verified> ci --omit=dev --offline --no-fund` | 0, 0 | 132 paketa runtime. Krahasimi i SHA-256 konfirmoi 1 155 skedarë të paketuar të barabartë me build-in. |
| Artefakti dhe smoke | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts test/database/ambulance-management.db-spec.ts` me `HOSPITALFLOW_P1101_RUNTIME_ARTIFACT` te paketa e verifikuar | 0 | 16 raste dhe të gjitha 35 operacionet reale me përgjigje të verifikuara ndaj OpenAPI. `/health` dhe `/health/ready` dhanë 200 në nisje. Gjatë ndërprerjes së PostgreSQL, liveness dha 200 dhe readiness dha 503. Rrugët provuese dhe dokumentacioni publik dhanë 404. |
| Audit i varësive | `npm.cmd audit --json --fetch-retries=1` dhe `npm.cmd audit --omit=dev --json --fetch-retries=1` | 0, 0 | Regjistri zyrtar npm raportoi zero gjetje në të dyja. |
| Git dhe checksum-et | `git diff --check`, `git status --short --branch`, `git check-attr text -- <migrim>` dhe SHA-256 për 29 skedarët SQL | 0 | HEAD-i lokal `974448236df38211f291b32618c1d18f4d2878e2`, staging bosh dhe `text: unset` për migrimet. Krahasimi verifikoi 25 migrimet në objektet Git dhe tri migrimet e P08–P10 në snapshot-in lokal. |

| Grupi | P10 | P11.01 të kaluara | Dështuan | U kapërcyen |
| --- | ---: | ---: | ---: | ---: |
| Unit | 260 | 266 | 0 | 0 |
| HTTP E2E | 233 | 238 | 0 | 0 |
| PostgreSQL | 670 | 688 | 0 | 0 |
| **Gjithsej** | **1 163** | **1 192** | **0** | **0** |

Krahasimi sipas skedarit, emrit dhe përsëritjes së emrit ruajti të 1 163 rastet e P10. Prova e artefaktit ekzekutoi 16 raste edhe një herë nga paketa e kompiluar. Inventari total i rasteve unike përfshin atë grup vetëm një herë. Vendosja nga zero dhe diff-i u verifikuan në provën e Hospital. Vendosja mbi P10, përsëritja dhe ruajtja e historikut u verifikuan me provën P11.01. Katalogu PostgreSQL konfirmoi edhe 3 159 kufizimet e tjera dhe 849 indekset. [Vendosja e pastër](../../backend/test/database/hospital.db-spec.ts) · [Integrimi i katalogut](../../backend/test/database/database-integration.db-spec.ts)

Gjatë provës fillestare të roleve, emri i tabelës së historikut u korrigjua te `hospitalflow_workflow.workflow_events` dhe granti ekzistues `can_read_mission` u pasqyrua saktë në pritjet e testit. Prova e korrigjuar kaloi 2 raste. Regresioni i parë HTTP gjeti një gabim te mock-u sinkron i adapterit të databazës. Mock-u u bë asinkron, sipas kontratës Prisma, dhe regresioni i plotë kaloi me 238 raste. Lint-i fillestar dha tri vërejtje për renditjen numerike në test. Pas korrigjimit lint-i përfundoi pa vërejtje. Kërkesat e auditit nga sandbox-i kthyen kodin 1 pa përgjigje nga regjistri. Pas eskalimit të komandave të auditit, të dy kthyen 0. Git raporton paralajmërimet vendore LF/CRLF për skedarët tekst. SHA-256 dhe atributet e migrimeve historike u verifikuan.

## Skedarët e P11.01

Puna e kësaj pakete ka 13 skedarë të rinj dhe 40 skedarë të përditësuar ndaj snapshot-it lokal P10. Ndryshimet te testet pararendëse përshtatin vetëm inventarët për 35 operacionet dhe migrimin 29.

### Krijuar

- [backend/prisma/migrations/20261206111500_integrate_ambulance_fleet_crew_mission_contracts/migration.sql](../../backend/prisma/migrations/20261206111500_integrate_ambulance_fleet_crew_mission_contracts/migration.sql)
- [backend/src/modules/ambulance-management/ambulance-commands.controller.ts](../../backend/src/modules/ambulance-management/ambulance-commands.controller.ts)
- [backend/src/modules/ambulance-management/ambulance-commands.service.ts](../../backend/src/modules/ambulance-management/ambulance-commands.service.ts)
- [backend/src/modules/ambulance-management/ambulance-contracts.spec.ts](../../backend/src/modules/ambulance-management/ambulance-contracts.spec.ts)
- [backend/src/modules/ambulance-management/ambulance-contracts.ts](../../backend/src/modules/ambulance-management/ambulance-contracts.ts)
- [backend/src/modules/ambulance-management/ambulance-errors.ts](../../backend/src/modules/ambulance-management/ambulance-errors.ts)
- [backend/src/modules/ambulance-management/ambulance-management.module.ts](../../backend/src/modules/ambulance-management/ambulance-management.module.ts)
- [backend/src/modules/ambulance-management/ambulance-reads.controller.ts](../../backend/src/modules/ambulance-management/ambulance-reads.controller.ts)
- [backend/src/modules/ambulance-management/ambulance-reads.service.ts](../../backend/src/modules/ambulance-management/ambulance-reads.service.ts)
- [backend/test/ambulance-management.e2e-spec.ts](../../backend/test/ambulance-management.e2e-spec.ts)
- [backend/test/database/ambulance-management.db-spec.ts](../../backend/test/database/ambulance-management.db-spec.ts)
- [backend/test/database/ambulance-runtime-baseline.db-spec.ts](../../backend/test/database/ambulance-runtime-baseline.db-spec.ts)
- [docs/architecture/ambulance-fleet-crew-mission-api.md](../../docs/architecture/ambulance-fleet-crew-mission-api.md)

### Përditësuar

- [AGENTS.md](../../AGENTS.md)
- [backend/prisma/migrations/README.md](../../backend/prisma/migrations/README.md)
- [backend/scripts/inspect-transaction-bindings.mjs](../../backend/scripts/inspect-transaction-bindings.mjs)
- [backend/src/app.module.ts](../../backend/src/app.module.ts)
- [backend/test/appointment-management.e2e-spec.ts](../../backend/test/appointment-management.e2e-spec.ts)
- [backend/test/cleaning-management.e2e-spec.ts](../../backend/test/cleaning-management.e2e-spec.ts)
- [backend/test/database/ambulance.db-spec.ts](../../backend/test/database/ambulance.db-spec.ts)
- [backend/test/database/appointment-management.db-spec.ts](../../backend/test/database/appointment-management.db-spec.ts)
- [backend/test/database/appointment.db-spec.ts](../../backend/test/database/appointment.db-spec.ts)
- [backend/test/database/authorization.db-spec.ts](../../backend/test/database/authorization.db-spec.ts)
- [backend/test/database/care.db-spec.ts](../../backend/test/database/care.db-spec.ts)
- [backend/test/database/cleaning-management.db-spec.ts](../../backend/test/database/cleaning-management.db-spec.ts)
- [backend/test/database/cleaning.db-spec.ts](../../backend/test/database/cleaning.db-spec.ts)
- [backend/test/database/communication.db-spec.ts](../../backend/test/database/communication.db-spec.ts)
- [backend/test/database/coordination.db-spec.ts](../../backend/test/database/coordination.db-spec.ts)
- [backend/test/database/database-integration.db-spec.ts](../../backend/test/database/database-integration.db-spec.ts)
- [backend/test/database/doctor-management.db-spec.ts](../../backend/test/database/doctor-management.db-spec.ts)
- [backend/test/database/emergency.db-spec.ts](../../backend/test/database/emergency.db-spec.ts)
- [backend/test/database/equipment.db-spec.ts](../../backend/test/database/equipment.db-spec.ts)
- [backend/test/database/hospital.db-spec.ts](../../backend/test/database/hospital.db-spec.ts)
- [backend/test/database/identity-sync.db-spec.ts](../../backend/test/database/identity-sync.db-spec.ts)
- [backend/test/database/laboratory.db-spec.ts](../../backend/test/database/laboratory.db-spec.ts)
- [backend/test/database/nursing.db-spec.ts](../../backend/test/database/nursing.db-spec.ts)
- [backend/test/database/nutrition.db-spec.ts](../../backend/test/database/nutrition.db-spec.ts)
- [backend/test/database/patient-management.db-spec.ts](../../backend/test/database/patient-management.db-spec.ts)
- [backend/test/database/pharmacy.db-spec.ts](../../backend/test/database/pharmacy.db-spec.ts)
- [backend/test/database/postgres-fixture.ts](../../backend/test/database/postgres-fixture.ts)
- [backend/test/database/radiology.db-spec.ts](../../backend/test/database/radiology.db-spec.ts)
- [backend/test/database/transport.db-spec.ts](../../backend/test/database/transport.db-spec.ts)
- [backend/test/database/workflow.db-spec.ts](../../backend/test/database/workflow.db-spec.ts)
- [backend/test/doctor-management.e2e-spec.ts](../../backend/test/doctor-management.e2e-spec.ts)
- [backend/test/nursing.e2e-spec.ts](../../backend/test/nursing.e2e-spec.ts)
- [backend/test/openapi.e2e-spec.ts](../../backend/test/openapi.e2e-spec.ts)
- [backend/test/patient-management.e2e-spec.ts](../../backend/test/patient-management.e2e-spec.ts)
- [backend/test/support/compiled-api-runtime.ts](../../backend/test/support/compiled-api-runtime.ts)
- [docs/architecture/backend-database-contracts.md](../../docs/architecture/backend-database-contracts.md)
- [docs/architecture/database-integration.md](../../docs/architecture/database-integration.md)
- [docs/architecture/database-operation-manifest.json](../../docs/architecture/database-operation-manifest.json)
- [docs/architecture/openapi.json](../../docs/architecture/openapi.json)
- [docs/architecture/overview.md](../../docs/architecture/overview.md)
