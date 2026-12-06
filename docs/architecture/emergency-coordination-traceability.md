# P02.09 — Gjurmueshmëria e kërkesave dhe verifikimi

Katalogët EM dhe ETC vijnë nga kërkesa për P02.09. Kodet AM ruajnë rendin dhe kuptimin nga [P02.08](ambulance-management.md#gjurmueshmëria-am-01-deri-am-24). Gjendja **DB** tregon kontratë databaze të implementuar në këtë paketë ose të ripërdorur. Gjendja **E pjesshme** shënon veprimet me kontratë të kufizuar. Çdo rresht identifikon punën e varur që mbetet për NestJS, ndërfaqen dhe shërbimet e jashtme. Katalogët propozues nuk japin miratim për përdorim real ose klinik.

## Provat e referencuara

| Prova | Çfarë verifikon |
|---|---|
| M | Instalimi me 9 migrime, përmirësimi nga P02.08 me `HANDOVER_PENDING`, rikomandimi, checksum-et, Prisma diff dhe katalogu i indekseve |
| S | Roli jo-pronar dhe pa BYPASSRLS. RLS, identiteti i verifikuar, profilet dhe anëtarësitë aktive, izolimi dhe audit/outbox i mbrojtur |
| D | Regjistrimi konkurrues dhe idempotent, revizionet, klasifikuesi, prioriteti, gatishmëria e flotës, rezervimi real, aftësia e konfiguruar |
| C | Refuzimi, caktimi i dytë, mbështetja, mbyllja e rastit dhe garat me mision/mbështetje aktive |
| G | Oferta, konfirmimi, revokimi eksplicit, zëvendësimi i destinacionit, mungesa e transportit dhe izolimi gjatë `REPEATABLE READ` |
| A | Marrja dhe konfirmimi i PRE_ARRIVAL/NEARBY, GPS me vjetërsi dhe saktësi, ETA për destinacionin, mesazhet me audiencë të verifikuar |
| E | Disponueshmëria, rezervimi konkurrues i ekipit/dhomës, prova e përgatitjes, repertori i specializimeve, gara e gatishmërisë, mbërritja para gatishmërisë |
| H | Evidencë ekzistuese e dorëzimit, mospërputhje mbërritjeje, sqarim i detyrueshëm, refuzim për version të vjetër dhe leje të papërshtatshme |
| T | Përgjegjësia për pacientin/episodin, një transferim për mision, rollback i biznesit/auditit/outbox/idempotencës, pranim konkurrues, garë me anulim |
| R | Mbyllja me pacient pas transferimit, mbështetja që pengon mbylljen, identiteti i njëjtë brenda spitalit, rikuperimi dhe inspektimi |
| P08 | Testet e mëparshme të [ambulancës](../../backend/test/database/ambulance.db-spec.ts) |
| P01–07 | Testet e mëparshme të [themelit, IAM, Org, Care, Workflow, Coordination dhe Appointment](../../backend/test/database) |

Grupet M, S, D, C, G, A, E, H, T dhe R referohen te [emergency.db-spec.ts](../../backend/test/database/emergency.db-spec.ts). Për DB sigurinë, fixtures krijojnë profile sintetike dhe zbatojnë `DatabaseService.transactionAs` nën rolin normal runtime.

## Emergency Dispatch Connect

| Kërkesa | DB, entiteti dhe operacioni i autorizuar | Kriteri dhe prova | Varësitë e mbetura |
|---|---|---|---|
| EM-01 Register Emergency Case | DB. `cases`, `register_case` nga dispeçeri aktiv në spitalin pronar | Pa pacient ose mision, referencë lokale dhe retry i sigurt. D, S | Nest endpoint dhe DTO. Formulari mobil. Integrimi i kanalit të raportimit pret miratim. |
| EM-02 Verify Emergency Location | DB. `incident_locations`, `record_location/read_incident` nga dispeçeri pronar | Vendndodhje e panjohur, raport/verifikim i dallueshëm dhe refuzim i koordinatave të pavlefshme. D | Nest endpoint. Hartë dhe histori në UI. Gjeokodim/navigim real. |
| EM-03 Record Authorized Emergency Classification | E pjesshme. `classifications`, `record_classification` nga mjeku emergjent i nominuar | Autor i njohur, histori, deklaratë minimale dhe prioritet operacional veçmas. D, S | API dhe formular i sigurt, katalog klinik dhe autorizim profesional i miratuar. |
| EM-04 View Available Ambulances and Resources | DB. `available_ambulances` nga dispeçeri në tenant-in aktiv. Përdor `vehicles/shifts/inspections/type_capabilities` | Turn, ekuipazh, gatishmëri, aftësi dhe rezervim i efektshëm. D, P08 | DTO dhe filtër në UI. Validimi fizik i gatishmërisë mbetet i jashtëm. |
| EM-05 Assign Ambulance to Emergency Case | DB. `case_missions`, `assign_mission/link_mission` nga dispeçeri pronar | Caktim/referencë atomike, një rezervim efektiv për automjet. D, C | API me version dhe retry, komandë UI. Asnjë dërgim jashtëm. |
| EM-06 Monitor Mission Acknowledgment and Acceptance | DB. `case_progress/case_timeline` nga dispeçeri, `advance_mission` nga ekuipazhi apropriuar P02.08 | `ASSIGNED/ACCEPTED/DECLINED` nga misioni real, caktimi historik. C, P08 | Nest endpoint, paraqitje mobil. Publisher për ndryshime në kohë reale. |
| EM-07 Monitor Ambulance Location and Mission Progress | E pjesshme. `case_progress` dhe `read_position/read_transport` P02.08 nga dispeçeri pronar | Vendndodhja, statusi dhe vjetërsia ruajnë burimin, rol i lidhur me misionin. A, C, P08 | API/hartë mobil dhe pajisje/routing real. |
| EM-08 Reassign or Escalate Emergency Mission | DB. `reassign_mission/coordinate_support` nga dispeçeri pronar, `support_requests` P02.08 | Historia, bllokim pas pranimit, kontroll dublikatash. C, R, P08 | Nest dhe UI për koordinim. Protokolli real pas marrjes së pacientit. |
| EM-09 Coordinate Receiving Hospital | DB. `offer_incoming` i autorizuar nga dispeçeri, destinacion i zgjedhur nga udhëheqësi P02.08 | Granti është specifik, pritësi konfirmon, revokim ose devijim mbyll aksesin. G, S | API dhe panel i ofertave. Marrëveshje dhe konfigurim real ndërspitalor. |
| EM-10 Communicate with Ambulance Crew | E pjesshme. `messages`, `send_message/acknowledge_message` për dispeçer pronar dhe ekuipazh aktual | Audiencë e verifikuar, deduplikim dhe konfirmim i atribuuar. A, S | Endpoint dhe UI. Kanal, publisher dhe transport i njoftimeve. |
| EM-11 Manage Multiple Emergency Cases | DB. `dispatch_cases`, `cases/case_missions` nga dispeçeri pronar | Numër i pavarur rastesh dhe misione të shumëfishta pa tejrezervim. D, C | API me paginim ekipi dhe dashboard mobil. Rregulla dispeçerie operacionale. |
| EM-12 Close Emergency Case and Review Timeline | DB. `close_case/case_timeline` nga dispeçeri pronar | Misionet ose mbështetja aktive bllokojnë mbylljen, historia mbetet. C, T, R | API për mbyllje/audit dhe ekran historiku. Rregulla të organizatës pritëse për rastet e jashtëzakonshme. |

## Emergency Team Connect

| Kërkesa | DB, entiteti dhe operacioni i autorizuar | Kriteri dhe prova | Varësitë e mbetura |
|---|---|---|---|
| ETC-01 View Hospital Emergency Dashboard | DB. `receiving_dashboard/incoming_progress` nga profesionisti i departamentit ose pjesëmarrësi i autorizuar | Metadata lokale në panel. Fazat ndërspitalore kërkojnë grant dhe kontekst. G, S | API e panelit, ndërfaqja dhe përditësimi në kohë reale. |
| ETC-02 Receive Ambulance Pre-Arrival Notification | E pjesshme. `incoming_alerts/process_alert`, `alert_receipts`, alarmi P02.08 | Destinacion efektiv, marrje/konfirmim i ndarë, audit. A, G | Nest dhe inbox mobil. Shpërndarja reale dhe prova e dorëzimit. |
| ETC-03 Receive I'm Nearby Alert | E pjesshme. `NEARBY` P02.08 dhe `alert_receipts` nga pjesëmarrësi pritës | Deduplikim, saktësia nuk nxjerr distancë, pa ndryshim të mbërritjes. A, P08 | UI dhe publisher. Validimi i pragjeve dhe konfigurimi i afërsisë. |
| ETC-04 Monitor Ambulance GPS and ETA | E pjesshme. `track_incoming` për koordinatorin/anëtarin e konfirmuar | Mostër minimale, saktësi, kohë, vjetërsi dhe ETA e vlefshme. A, G | Endpoint, hartë. Pajisje GPS dhe routing real. |
| ETC-05 Review Prehospital Patient Report | E pjesshme. `prehospital_projection` nga anëtar i konfirmuar me `handover.review` | Vetëm evidenca minimale e misionit. Revokimi dhe lirimi mbyllin aksesin. E, G, H | Nest DTO dhe ndërfaqe klinike. Katalog i miratuar dhe reconciliation. |
| ETC-06 Review Emergency Staff Availability | DB. `availability_declarations`, `declare_availability/receiving_resources` nga vetë personi dhe koordinatori | Deklaratë e afatizuar dhe disponueshmëri e verifikuar për caktim. E, S | API, roster UI. Planifikim, orare dhe verifikim licence. |
| ETC-07 Assign Emergency Response Team | DB. `teams/team_members/team_assignments/assigned_members`, `assign_team/acknowledge_team` | Statuse aktive, konfirmime individuale, historik dhe rezervime konkurruese të kontrolluara. E | Endpoint dhe ekran caktimi. Politika lokale e turnit dhe përbërjes. |
| ETC-08 Confirm Emergency Team Readiness | DB. `readiness_attestations`, `confirm_readiness` nga pjesëmarrësi i ekipit | Përgatitja, mbështetja, skadimi dhe gara rivlerësohen. E | API dhe panel. Testimi fizik i procedurës dhe trajtimi në emergjencë reale. |
| ETC-09 Prepare Emergency Room | DB. `room_reservations/preparations`, `reserve_room/record_preparation` nga pjesëmarrësi i autorizuar | Dhomë aktive dhe ekskluzive, kontroll me autor, ruajtje e okupimit. E | API, formular dhe lidhje me procesin e pastrimit. Verifikim fizik i dhomës. |
| ETC-10 Prepare Emergency Equipment | E pjesshme. `preparation_definitions/preparations/preparation_results`, staf i caktuar | Kontroll i konfiguruar, `FAILED`, `UNAVAILABLE` ose `PASS`, audit. E | API dhe listë kontrolli. Inventar dhe rezervim pajisjesh fizike. |
| ETC-11 Request Specialist Assistance | DB. `specialist_requests`, `request_specialist/change_specialist`, Care specializime | Kërkesa, caktimi, pranimi dhe zgjidhja kanë prova veçmas. E | API dhe komandë UI. Lajmërim real, licencë dhe disponueshmëri e verifikuar. |
| ETC-12 Communicate with Approaching Ambulance | E pjesshme. `messages`, `send_message/read_messages` për ekipin e konfirmuar dhe ekuipazhin | Audiencë e saktë, grant efektiv, konfirmim i atribuuar. A, G | API dhe bisedë operacionale në UI. Kanal real. |
| ETC-13 Confirm Ambulance Arrival and Receive Patient | DB. `arrival_observations`, `observe_arrival` nga pjesëmarrësi pritës | Evidencë e dallueshme nga GPS dhe deklarimi i ekuipazhit. E, H | API, komanda mobil dhe proces i pritjes fizike. |
| ETC-14 Accept Patient Handover and Transfer Responsibility | DB. `handover_versions/reviews/responsibility_transfers`, `accept_handover` nga mjeku i ekipit | Version aktual i rishikuar, pacient lokal, atomik, i sigurt në retry dhe garë. H, T, R | API klinike me autorizim, UI dhe pajtim identiteti. Miratim ligjor dhe klinik. |
| ETC-15 Coordinate Multiple Incoming Emergency Cases | DB. `receiving_dashboard/receiving_plan`, burime dhe status për rast | Izolim, staf/dhomë ekskluzive, përparim dhe gatishmëri të pavarur. E, G | API dhe panel shumë-rastesh. Politikat lokale të prioritizimit. |

## Përditësimi i AM-01 deri AM-24

| Kodi | Kontrata e përdorur dhe autorizimi | Kriteri dhe prova | Varësitë e mbetura |
|---|---|---|---|
| AM-01 | DB. IAM, staff dhe `transactionAs`. Vetëm subjekt i verifikuar dhe aktiv | Refuzim për tenant dhe anëtarësi të pavlefshme. S, P08, P01–07 | Sinkronizim real Supabase në backend dhe rrjedha e identitetit në mobil. |
| AM-02 | DB. `shifts/activate_shift` P02.08 nga aktori përkatës | Turn ekskluziv për automjet/ekip. P08 | API dhe UI nisjeje, rregulla fizike të turnit. |
| AM-03 | DB. `vehicle_status/available_ambulances`. Lexim sipas rolit ose caktimit | Status dhe burime pa zgjerim tenant-i. D, P08 | API dhe ekran statusi. Telemetri reale kur miratohet. |
| AM-04 | DB. `inspections/record_inspection` nga ekuipazhi i caktuar | Dëshmi `PASS` e kërkuar për gatishmëri. R, P08 | API/forms. Kontrollet dhe miratimi fizik. |
| AM-05 | DB. `confirm_readiness/set_vehicle_state` nga aktori P02.08 | Rikuperimi i ndarë, inspektim i ri para disponueshmërisë. R, P08 | API/UI i flotës. Proces i mirëmbajtjes reale. |
| AM-06 | DB. `assign_mission` P02.09 përdor rezervim P02.08 | Garë me vetëm një caktim, rast dhe mision në të njëjtin transaksion. D | API dhe UI nga rast në mision. Shpërndarja reale e alarmit. |
| AM-07 | DB. `advance_mission(ACCEPTED)` nga udhëheqësi dhe `case_progress` dispeçer | Pranimi pasqyrohet te rasti. C, P08 | API dhe komanda mobil. Publisher për përditësime. |
| AM-08 | DB. `DECLINED`, `reassign_mission` nga dispeçeri pronar | Refuzim i atribuuar dhe caktim pasues me histori. C, P08 | API dhe UI për refuzim/rialokim. Protokoll operacional. |
| AM-09 | DB. `advance_mission(EN_ROUTE_TO_SCENE)` nga ekuipazhi aktiv | Kërkon pranim dhe ruan rendin e gjendjeve. P08 | Komandë API/mobil. Udhëzimi dhe rruga reale. |
| AM-10 | DB. `scene_locations` P02.08 dhe `incident_locations` P02.09 | Burim njerëzor, vendndodhje e panjohur dhe revizione. D, P08 | API për revizion efektiv, hartë/navigim. Geocoding real. |
| AM-11 | E pjesshme. `gps_samples/eta_estimates`, projeksion i autorizuar `track_incoming` | Vjetërsia, saktësia dhe kufiri i destinacionit. A, G, P08 | API dhe UI. GPS, rrugëzim dhe ETA real. |
| AM-12 | DB. `AT_SCENE` nga ekuipazhi aktiv | GPS dhe raportet ruajnë ndarjen nga gjendja. P08 | API dhe komanda mobil. Përdorim dhe validim fizik. |
| AM-13 | DB. `prehospital_encounters` nga stafi klinik. Episod pritës pas pranimit | Identitet i përkohshëm, retry dhe referenca të sakta. T, R, P08 | API, UI e pacientit dhe pajtim i kartelës. Identifikim real. |
| AM-14 | E pjesshme. `care_records.ASSESSMENT` dhe `prehospital_projection` e kufizuar | Autor, versioni i evidencës dhe projeksioni pa identitet. E, H, P08 | API dhe UI klinike. Skema e miratuar për matje. |
| AM-15 | E pjesshme. `care_records.INTERVENTION` me leje klinike | Kontroll i detyrës klinike dhe historikut. P08 | API/UI. Katalog i procedurave dhe të dhënave të miratuara. |
| AM-16 | DB. `support_requests/coordinate_support` nga ekuipazhi/dispeçeri sipas kontratës | Kërkesë e vetme aktive për lloj, mbyllje eksplicite. C, R, P08 | API, UI dhe protokoll real i ndihmës/reagimit. |
| AM-17 | DB. `destinations` P02.08 dhe `offer_incoming` i P02.09 | Lidhje me destinacionin, revokim në ndryshim. G, P08 | API/UI e destinacioneve. Marrëveshje reale të spitaleve. |
| AM-18 | DB. `PICKED_UP/TRANSPORTING` nga ekuipazhi, pritësi me grant | Transport me pacient/destinacion, pavarësi nga ndjekja. H, P08 | API dhe UI. Validim operacional i transportit. |
| AM-19 | E pjesshme. `read_position/position_history/read_transport/track_incoming` | Historiku vetëm brenda scope dërgues, projeksion minimal për pritësin. A, G, S, P08 | API/UI me hartë, offline dhe retention. |
| AM-20 | E pjesshme. `NEARBY` manual nga udhëheqësi, `process_alert` te pritësi | Saktësi dhe vjetërsi. Konfirmimi i alarmit nuk krijon mbërritje. A, P08 | API, UI, publisher dhe validim i distancës/afërsisë. |
| AM-21 | DB. `AT_HOSPITAL` nga ekuipazhi, `observe_arrival` nga pritësi | Destinacion efektiv. Vëzhgime dhe mospërputhje eksplicite. H, E | API dhe UI. Procedura reale në mbërritje. |
| AM-22 | DB. `handovers/submitted_handover` dhe rishikim/pranim i P02.09 | Misioni P02.08 i migruar shkon nga dorëzim në transferim. M, H, T | API, UI klinike dhe protokoll për sqarime me dokumente. |
| AM-23 | DB. `complete_transport` pas transferimit ose `NO_TRANSPORT` P02.08 | Përgjegjësi e zgjidhur, rikuperim dhe inspektim i veçantë. R, G, P08 | API dhe UI e rikuperimit. Proces operacional dhe kontrolle fizike. |
| AM-24 | DB. `mission_history/case_timeline` dhe audit/outbox | Histori tenant-safe, evidenca e korrigjimeve dhe rollback. M, S, T, P08 | API dhe ekran historiku. Analitikë ndërspitalore dhe politika retention. |

## Regjistri i kërkesave të mbetura

| Statusi | Çështjet |
|---|---|
| E pjesshme | Modeli lokal i identitetit dhe `TEMPORARY`, konteksti i departamentit për P02.09, evidenca e sqarimit të dorëzimit, disponueshmëria e deklaruar, projeksioni GPS/ETA, ngjarjet e audituara dhe outbox-i. Kontrata e planifikimit dhe specialistit mbulon vetëm konfigurimin e aprovuar të kësaj pakete. |
| E shtyrë | Verifikimi dhe sinkronizimi real i identitetit Supabase, kontaktet e pacientit dhe kontaktet emergjente, pajtimi i kartelës/identitetit, verifikimi i licencës, autorizimi i gjerë klinik sipas departamentit, delegimi klinik, shënime klinike, pajtimi i amendamenteve në përgjigje, rikthimi dhe rihapja e detyrave klinike. |
| E shtyrë | Ofertat e listës së pritjes, QR check-in, konfliktet e vizitave ndërspitalore, lidhja vizitë–episod. Misionet me shumë pacientë, zëvendësimi pas marrjes së pacientit, turnet/ndërrimi i koordinatorëve pritës, riaktivizimi i grantit të revokuar, inventari dhe rezervimi ekskluziv real i pajisjeve. |
| E shtyrë | Pajisje GPS reale, routing dhe ofrues ETA, sinkronizim offline, politika e mbajtjes së telemetrisë, komunikimi real i emergjencës, publikimi i outbox-it, push dhe ndërfaqet mobile. |
| E bllokuar për dislokim | Marrëveshje ndërmjet organizatave, përgjegjësi ligjore dhe autorizim klinik, katalog i klasifikimit dhe sqarimeve klinike, politika e trajtimit të rasteve kur burimet mungojnë. |
| E patestuar në terren | Vërtetimi operacional i 60 s dhe 100 m, përcaktimi i afërsisë reale, rrugët dhe ETA, gatishmëria fizike, praktika reale e dorëzimit dhe pranimit. |


## Regjistri i validimit më 1 dhjetor 2026

| Komanda ose prova | Rezultati |
|---|---|
| `npm.cmd run build` | 0. NestJS build dhe gjenerimi paraprak kaluan. |
| `npm.cmd test` | 0. 20/20 teste unit në 3 skedarë. |
| `npm.cmd run test:e2e` | 0. 5/5 teste E2E. |
| `npm.cmd run lint` | 0. Kontrolli i backend-it dhe i testeve kaloi. |
| `npx.cmd --no-install tsc --noEmit` | 0 në backend dhe 0 në mobile. |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | 0 për të dyja, Prisma 7.10.1. |
| `npm.cmd run test:db -- --reporter=default --reporter=json --outputFile.json=<temp>` | 0. PostgreSQL 18.0 në loopback, 215/215 teste në 9 skedarë. Nga këto 192 janë të paketave të mëparshme dhe 23 janë të P02.09. |
| `prisma migrate deploy` nga fixture | 0 në databazë të pastër, nga konfigurimi me tetë migrime dhe në përsëritje. Kaloi misioni P02.08 me dorëzim të paraqitur. U ruajtën të dhënat e mëparshme dhe tetë checksum-et. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` nga fixture | 0. Pa diferenca të modelueshme nga Prisma. Kontrollet, RLS, trigger-at dhe indekset specifike të PostgreSQL kontrollohen veçmas në katalog. |
| `npm.cmd run prepare:runtime -- <temp>`, `npm.cmd ci --omit=dev --offline --no-audit --no-fund` | 0. Instaluan 131 paketa në artefaktin e izoluar. Importi i Prisma Client, `PrismaPg`, modelit të transferimit dhe enum-it `COMPLETED` kaloi pa Prisma CLI ose mjetet e zhvillimit në artefakt. |
| Procese të NestJS nga artefakti i ndërtuar | 0. Vetëm loopback. `GET /health` dha 200 dhe `GET /health/ready` dha 503 me databazën sintetike të paarritshme. |
| `npm.cmd audit --json`, `npm.cmd audit --omit=dev --json` | 0 për të dyja. Zero gjetje para dhe pas P02.09. Asnjë ndryshim i varësive nga P02.09. |
| `git diff --check`, `git status --short --branch` | 0 për të dyja. Dega `feature/hospitalflow-one-architecture` me ndryshimet e mëparshme dhe P02.09 të papërfshira në commit. |

Gjithsej 240 teste automatike kaluan. Ekzekutimi i PostgreSQL zgjati 187,90 s në tri workere. Për P02.09, ngritja e fixture-s, migrimi dhe konfigurimi sintetik morën 52,803 s. Shuma e kohëve të 23 testeve ishte 10,056 s dhe suita me ngritje e mbyllje mori 65,142 s. Këto matje i përkasin konfigurimit lokal të testimit.

Verifikimi fillestar identifikoi një përplasje emri mes modelit dhe enum-it Prisma, fushën e gabuar `vehicles.code` në projeksionin e flotës dhe një krahasim kohe të fixture-s të varur nga ora e aplikacionit. Korrigjimet përdorën `EmergencyPreparationOutcome`, `fleet_code` dhe kohën e regjistruar në PostgreSQL. Testi i listës së indekseve të workflow-t u përditësua për të kontrolluar edhe `workflow_events_emergency_timeline_idx`. U ripërsëritën kontrollet e migrimit, skemës dhe gjithë suitës së PostgreSQL.

### SHA-256 në disk

| Migrimi | SHA-256 |
|---|---|
| P02.01 | `abbaa7da90db1db300f6ce137b07e6fe624c71ce036b8638913cb48910b0f897` |
| P02.02 | `62f8fec69e3f83dbb06f7e5106267fa83a63b46c7af562ab5cc8e88157a90178` |
| P02.03 | `d88930be48b785a601c4cc238d381f11a034a007de4f23eda7469b81b484f37e` |
| P02.04 | `3b2d09d7192fb4ffb4b24c0ece4a89831e9c13d10043814098c4545c991a95c6` |
| P02.05 | `607ce3b0c48e98705bef65e9108e73599c823ad925d78a997289abf2732716d5` |
| P02.06 | `7f55c875e7182d6bfbfe7f99f8413d62b29edc0f2dd29f39e8c53fb4b79355b9` |
| P02.07 | `8d2c85953122ee3e665284bab4fbcffcf6bc00ac3fe2fd892c09196043203e36` |
| P02.08 | `963fd8f2c584b41a95bcdf9ab754f348be5680bd048d924bae596ae88630638f` |
| P02.09 | `093e6339cddc0082fa40fcd34d8f48db376e956f79b071ae5b1081a26f555843` |


## API-ja e dispeçerisë në P12

Gjurmueshmëria e mësipërme regjistron gjendjen e P02.09. P12 lidh kërkesat EM-01–EM-12 me operacionet vendase PostgreSQL dhe API-në e autorizuar të dispeçerisë. Katalogu EM-DISP-01–20 dhe provat e artefaktit dokumentohen veçmas nga kriteret e Emergency Team Connect. [Gjurmueshmëria P12](emergency-dispatch-api.md#gjurmueshmëria-burimore-em-01em-12)


## Gjurmueshmëria e API-së pritëse

P13.01 lidh kërkesat origjinale ETC-01–ETC-15 me kufirin operacional të pritësit. Katalogu ETC-TEAM-01–ETC-TEAM-20 identifikon kriteret e inxhinierisë për këtë paketë. Rishikimi, sqarimi klinik, pranimi i dorëzimit dhe transferimi i përgjegjësisë lidhen me P13.02. [Harta ETC dhe matrica ETC-TEAM](emergency-team-resource-readiness-api.md)


## Gjurmueshmëria e P13.02

P13.02 lidh ETC-05, ETC-13 dhe ETC-14 me evidencën e dorëzimit, rishikimin e versionuar, pranimin dhe transferimin autoritativ. Matrica e konsoliduar mbulon të pesëmbëdhjetë formulimet origjinale ETC dhe 40 kriteret e inxhinierisë. [Gjurmueshmëria e plotë P13](emergency-team-backend-acceptance.md) · [Kontratat P13.02](emergency-handover-responsibility-transfer-api.md)
