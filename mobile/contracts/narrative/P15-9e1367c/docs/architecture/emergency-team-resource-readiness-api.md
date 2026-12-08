# P13.01 — Emergency Team Connect, burimet dhe gatishmëria

P13.01 përdor kontratat e departamentit pritës në Emergency Coordination mbi bazën e verifikuar P12. Katalogu i pranimit inxhinierik dhe kërkesat burimore ETC mbeten identifikues të veçantë.

## Katalogu i pranimit

- ETC-TEAM-01 — Production Emergency Team Connect module.
- ETC-TEAM-02 — Authorized incoming Emergency case retrieval.
- ETC-TEAM-03 — Receiving hospital and destination context integrity.
- ETC-TEAM-04 — Authorized GPS and ETA presentation contracts.
- ETC-TEAM-05 — Eligible Emergency personnel retrieval.
- ETC-TEAM-06 — Authorized Emergency team allocation.
- ETC-TEAM-07 — Staff assignment and professional responsibility integrity.
- ETC-TEAM-08 — Authorized staff acknowledgement.
- ETC-TEAM-09 — Authorized room and resource availability retrieval.
- ETC-TEAM-10 — Exclusive room and resource reservation integrity.
- ETC-TEAM-11 — Authorized allocation replacement and historical preservation.
- ETC-TEAM-12 — Mandatory preparation and readiness evidence.
- ETC-TEAM-13 — Authoritative Emergency team readiness determination.
- ETC-TEAM-14 — Authorized patient arrival registration.
- ETC-TEAM-15 — Destination diversion and sharing-grant revocation integrity.
- ETC-TEAM-16 — Concurrent allocation and expected-version protection.
- ETC-TEAM-17 — Patient custody, receiving authority and cross-domain safeguards.
- ETC-TEAM-18 — Contextual authorization, privacy and hospital isolation.
- ETC-TEAM-19 — Transactional, idempotency, audit and outbox integrity.
- ETC-TEAM-20 — Production API, OpenAPI, complete regression and P13.02 handoff.


## Kërkesat burimore ETC

Katalogu ETC i P02.09 dhe kërkesat EM-01–EM-12 të dispeçerisë ruhen në dokumentet burimore. Këtu paraqitet ndarja e funksioneve të pritjes. [Gjurmueshmëria P02.09](emergency-coordination-traceability.md) · [Kontrata P12 dhe EM-01–EM-12](emergency-dispatch-api.md)

| Kërkesa origjinale | Evidenca dhe kufiri P13.01 | Vazhdimi |
| --- | --- | --- |
| ETC-01 — View Hospital Emergency Dashboard. | Kthimi i radhës dhe i një rasti për departamentin pritës me metadata lokale për ofertën. | Paneli dhe përditësimi në kohë reale mbeten për ndërfaqen. |
| ETC-02 — Receive Ambulance Pre-Arrival Notification. | Raporti `PRE_ARRIVAL`, marrja dhe konfirmimi njerëzor për destinacionin aktual. | Shpërndarja jashtë sistemit dhe ndërfaqja e njoftimeve trajtohen veçmas. |
| ETC-03 — Receive I'm Nearby Alert. | Raporti `NEARBY` i deklaruar nga burimi P11.02 dhe konfirmimi i atribuuar. | Pragjet reale të afërsisë dhe shpërndarja jashtë sistemit mbeten për integrim. |
| ETC-04 — Monitor Ambulance GPS and ETA. | Pozicioni efektiv dhe ETA e deklaruar nga ekuipazhi, me burim, kohë dhe vjetërsi. | Pajisjet, harta dhe routing real mbeten jashtë provës sintetike. |
| ETC-05 — Review Prehospital Patient Report. | Përdoren vetëm identifikuesit operacionalë të rastit, misionit dhe destinacionit. | Rishikimi i raportit klinik paraspitalor dhe i revizionit të dorëzimit i përket P13.02. |
| ETC-06 — Review Emergency Staff Availability. | Personeli i deklaruar, me përgjegjësi dhe tregues të caktimit të hapur. | Evidenca e licencës profesionale kërkon burim institucional. |
| ETC-07 — Assign Emergency Response Team. | Konfigurimi i roster-it, alokimi, konfirmimi individual, zëvendësimi dhe historiku. | Lista e kompetencave klinike dhe procedurat institucionale mbeten të jashtme. |
| ETC-08 — Confirm Emergency Team Readiness. | Vlerësim i atribuuar i ekipit dhe i provave aktive, me rezultatin aktual në rast dhe në histori. | Gatishmëria operacionale varet nga konfigurimi i departamentit. |
| ETC-09 — Prepare Emergency Room. | Topologjia aktive, okupimi, rezervimi ekskluziv dhe prova e kërkuar për dhomën aktuale. | Hygiene ruan historikun dhe verifikimin e vet. |
| ETC-10 — Prepare Emergency Equipment. | Caktimi dhe rezultati i provës së përgatitjes së pajisjeve për ekipin aktual. | Inventari fizik, rezervimi i asetit dhe verifikimi i mirëmbajtjes mbeten në Equipment. |
| ETC-11 — Request Specialist Assistance. | Kërkesa, caktimi, pranimi, zgjidhja dhe anulimi mbi specializimin aktiv lokal. | Katalogu profesional administrohet në Care. |
| ETC-12 — Communicate with Approaching Ambulance. | Lexim, dërgim te ekuipazhi dhe konfirmim për marrësin e caktuar. Testi merr trafikun hyrës përmes rutinës së autorizuar të ekuipazhit. | UI-ja e ekuipazhit dhe kanali i dorëzimit jashtë API-së mbeten të ndara. |
| ETC-13 — Confirm Ambulance Arrival and Receive Patient. | Regjistrohet vëzhgimi i mbërritjes ose mospërputhjes, me autor dhe fazën e deklaruar. | Marrja klinike e pacientit dhe kujdestaria e spitalit pritës i përkasin P13.02. |
| ETC-14 — Accept Patient Handover and Transfer Responsibility. | Mbërritja lë të paprekura dorëzimin, përgjegjësinë dhe kujdestarinë e ekuipazhit. | Rishikimi, sqarimi, pranimi dhe transferimi atomik i përgjegjësisë janë P13.02. |
| ETC-15 — Coordinate Multiple Incoming Emergency Cases. | Faqosje e rasteve aktive, kufizim sipas tenant-it, ekskluzivitet i stafit dhe i dhomës në gara. | Shfaqja e panelit dhe përditësimi në kohë reale kërkojnë punë në ndërfaqe. |

## Kontratat HTTP dhe PostgreSQL

Shtigjet në tabelë marrin prefiksin `/api/v1/hospitals/emergency-team`. Rutinat SQL janë në `hospitalflow_emergency`. Rrugët përdorin bearer-in, `X-Hospital-Id` dhe një kontekst të rindërtuar në transaksion. Çdo komandë kërkon `Idempotency-Key`. Veprimet me `version` përdorin versionin e ofertës pritëse ose versionin e kërkesës së specialistit kur bëhet caktimi, përgjigjja apo anulimi. Mesazhi dalës përdor `missionVersion`. Përgjigjet e komandave japin ID-në e rezultatit. [OpenAPI i gjeneruar](openapi.json) · [Manifesti PostgreSQL](database-operation-manifest.json)

| HTTP | SQL | Leja efektive | OpenAPI operationId |
| --- | --- | --- | --- |
| `GET /cases` | `list_receiving_cases` | `emergency.incoming.read` | `listEmergencyReceivingCases` |
| `GET /cases/{incomingId}` | `read_receiving_case` | `emergency.incoming.read` | `getEmergencyReceivingCase` |
| `GET /cases/{incomingId}/tracking` | `track_incoming` | `emergency.incoming.acknowledge` | `getEmergencyReceivingTracking` |
| `GET /personnel` | `list_receiving_personnel` | `emergency.team.assign` | `listEmergencyReceivingPersonnel` |
| `GET /cases/{incomingId}/resources` | `list_receiving_resources` | `emergency.team.assign` | `listEmergencyReceivingResources` |
| `GET /cases/{incomingId}/team-assignments` | `list_receiving_assignments` | `emergency.incoming.read` | `listEmergencyReceivingAssignments` |
| `GET /cases/{incomingId}/team-assignments/{assignmentId}/members` | `list_receiving_members` | `emergency.incoming.read` | `listEmergencyReceivingMembers` |
| `GET /cases/{incomingId}/room-reservations` | `list_receiving_reservations` | `emergency.incoming.read` | `listEmergencyReceivingReservations` |
| `GET /cases/{incomingId}/history` | `list_receiving_history` | `emergency.incoming.read` | `listEmergencyReceivingHistory` |
| `GET /cases/{incomingId}/alerts` | `incoming_alerts` | `emergency.incoming.acknowledge` | `listEmergencyReceivingAlerts` |
| `GET /cases/{incomingId}/messages` | `read_messages` | `emergency.communication` | `listEmergencyReceivingMessages` |
| `POST /unit` | `configure_receiver` | `emergency.resources.configure` | `configureEmergencyReceivingUnit` |
| `POST /teams` | `configure_team` | `emergency.resources.configure` | `configureEmergencyReceivingTeam` |
| `POST /teams/{teamId}/members` | `configure_member` | `emergency.resources.configure` | `configureEmergencyReceivingTeamMember` |
| `POST /availability` | `declare_availability` | `emergency.team.acknowledge` | `declareEmergencyReceivingAvailability` |
| `POST /cases/{incomingId}/offer-response` | `change_incoming` | `emergency.incoming.acknowledge` | `respondToEmergencyReceivingOffer` |
| `POST /cases/{incomingId}/team-assignments` | `assign_team` | `emergency.team.assign` | `assignEmergencyReceivingTeam` |
| `POST /cases/{incomingId}/team-acknowledgements` | `acknowledge_team` | `emergency.team.acknowledge` | `acknowledgeEmergencyReceivingAssignment` |
| `POST /cases/{incomingId}/room-reservations` | `reserve_receiving_room` | `emergency.room.reserve` dhe `emergency.team.assign` për zëvendësim | `reserveEmergencyReceivingRoom` |
| `POST /cases/{incomingId}/resource-releases` | `release_receiving_resources` | `emergency.team.assign` dhe `emergency.room.reserve` kur lirohet dhoma | `releaseEmergencyReceivingResources` |
| `POST /preparation-definitions` | `configure_preparation` | `emergency.resources.configure` | `configureEmergencyReceivingPreparation` |
| `POST /cases/{incomingId}/preparations` | `assign_preparation` | `emergency.team.assign` | `assignEmergencyReceivingPreparation` |
| `POST /cases/{incomingId}/preparations/{preparationId}/evidence` | `record_preparation` | `emergency.team.acknowledge` dhe `emergency.room.prepare` ose `emergency.equipment.prepare` sipas detyrës | `recordEmergencyReceivingPreparation` |
| `POST /cases/{incomingId}/readiness` | `confirm_readiness` | `emergency.readiness.confirm` | `confirmEmergencyReceivingReadiness` |
| `POST /cases/{incomingId}/arrivals` | `observe_arrival` | `emergency.arrival.confirm` | `observeEmergencyReceivingArrival` |
| `POST /cases/{incomingId}/alerts/{reportId}/receipt` | `process_alert` | `emergency.incoming.acknowledge` | `processEmergencyReceivingAlert` |
| `POST /cases/{incomingId}/specialist-requests` | `request_specialist` | `emergency.specialist.manage` | `requestEmergencyReceivingSpecialist` |
| `POST /cases/{incomingId}/specialist-requests/{requestId}/assignment` | `change_specialist` | `emergency.specialist.manage` | `assignEmergencyReceivingSpecialist` |
| `POST /cases/{incomingId}/specialist-requests/{requestId}/cancellation` | `change_specialist` | `emergency.specialist.manage` | `cancelEmergencyReceivingSpecialist` |
| `POST /cases/{incomingId}/specialist-requests/{requestId}/response` | `change_specialist` | `emergency.specialist.respond` | `respondToEmergencyReceivingSpecialist` |
| `POST /cases/{incomingId}/messages` | `send_message` | `emergency.communication` | `sendEmergencyReceivingMessage` |
| `POST /cases/{incomingId}/messages/{messageId}/acknowledge` | `acknowledge_receiving_message` | `emergency.communication` | `acknowledgeEmergencyReceivingMessage` |

### Konteksti pritës dhe privatësia

Ofruesi i identitetit dhe IAM verifikojnë subjektin, profilin dhe anëtarësinë aktive. SQL kërkon rolin efektiv emergjent, caktimin aktiv në departament dhe burimin e saktë. Radhën e shohin profesionistët e departamentit. Një ofertë shfaq vetëm ID-në lokale, statusin, versionin dhe kohët. Pas konfirmimit, operatori që pranoi ose anëtari i caktuar dhe i konfirmuar mund të lexojë lidhjen me spitalin dërgues, rastin, misionin, destinacionin, rezervimet dhe evidencën e mbërritjes. GPS dhe ETA vijnë nga `track_incoming` me burimin dhe kohën e vlefshme të misionit. Identiteti dhe dokumentimi klinik i pacientit mbeten të mbrojtur nga kontratat Care dhe të dorëzimit.

`receiving_gate` dhe `sender_gate` mbrojnë leximet dhe shkrimet për lidhjen e destinacionit. Radhët dhe historiku i caktimeve kërkojnë kufij në SQL dhe rend zbritës sipas kohës dhe UUID-së. Disponueshmëria renditet sipas skadimit dhe UUID-së së stafit. `CursorCodec` nënshkruan kursoret me koleksionin, spitalin, subjektin, anëtarësinë, rendin dhe filtrat. Faqja kërkon sërish lejet aktive. Mesazhet kanë kufi deri në 100 dhe raportet e alertit deri në dy lloje për destinacion. Këto dy lista përdorin kufizimet native të granteve.

### Ekipi, burimet dhe gatishmëria

`configure_receiver`, `configure_team`, `configure_member` dhe `configure_preparation` lejojnë konfigurim administrativ për spitalin. Autoriteti operacional i përket stafit emergjent të departamentit. Roster-i përdor përgjegjësitë `COORDINATOR`, `PHYSICIAN` dhe `NURSE`. `assign_team` kontrollon deklaratën e fundit aktive të disponueshmërisë, rolin për detyrën dhe ekskluzivitetin. `acknowledge_team` i atribuon konfirmimin anëtarit aktual. Zëvendësimi i ekipit mbyll caktimet e mëparshme me kohën e lirimit dhe ruan historikun.

`reserve_receiving_room` lidh rezervimin me ofertën aktive, kontrollon versionin, bllokon hartëzimin e dhomës dhe kontrollon okupimin aktual të Care. Rezervimi përdor indeksin unik ekzistues të dhomës. Zëvendësimi ekzekuton lirim dhe rezervim brenda të njëjtit transaksion. Pas një dështimi në dhomën e re, rezervimi fillestar, versioni, auditimi dhe outbox-i rikthehen bashkë. Projekson veçmas një rezervim aktiv dhe okupimin nga Care. Care ruan autoritetin për lëvizjet dhe shtretërit. Rezervimi nuk regjistron episod ose vendndodhje Care.

Detyrat `ROOM` dhe `EQUIPMENT` kërkojnë caktim dhe provë të atribuuar për ekipin aktual. Room kërkon edhe rezervimin aktual. `confirm_readiness` vlerëson përgjegjësitë e detyrueshme, konfirmimet, provat `PASS` dhe kërkesat e specializimit nëse departamenti i kërkon. Projekcioni `ready` vlerëson sërish provën për parakushtet aktuale. Historiku ruan evidencën e mëparshme. P10 Hygiene ruan provat dhe procesin e verifikimit. Statusi, rezervimi dhe mirëmbajtja fizike e aseteve mbeten nën Equipment.

### Devijimi, revokimi dhe mbërritja

P11.02 gjeneron revizionin e destinacionit përmes misionit. Trigger-i ekzistues `emergency_supersede_incoming` mbyll grantin e vjetër dhe liron ekipin e dhomën sipas kontratës native. P12 krijon ose revokon ofertën me operacionet e `sharing`. Vetëm granti i ri mund të hapë kontekstin e pritësit të ri. Evidenca historike dhe audit/outbox mbeten të ruajtura. Riprovimi i një komande të suksesshme kërkon prapë identitet, rol, departament dhe grant të vlefshëm.

`observe_arrival` ruan `OBSERVED` ose `DISCREPANCY` me autor, kohë UTC, fazën e deklaruar nga Ambulance dhe gatishmërinë në çastin e vëzhgimit. Faza e mbërritjes fizike përdor komandën ekzistuese të P11.02. Ngjarja e pritjes ruan kujdestarinë e ekuipazhit, versionin e misionit, pacientët dhe episodet e pritësit, rishikimet dhe transferimet. `close_case` vazhdon të zbatojë parakushtet e pavarura. [Ambulanca P11.02](ambulance-transport-handover-api.md) · [Dispeçeria P12](emergency-dispatch-api.md)

### Transaksionet dhe mjedisi i sigurisë

Shërbimet `EmergencyTeamCommandsService` dhe `EmergencyTeamReadsService` përdorin `ContextualOperationService` me SQL të parametrizuar, skema strikte, leje efektive dhe kontekst transaksional. Gabimet e validimit, të versionit dhe konfliktit të idempotencës ruajnë kodet standarde. Një leje efektive e pamjaftueshme kthen `403`. Mohimi për burimin, grantin ose departamentin maskohet si `404`. Koordinimi përdor qëndrueshmërinë vendase të idempotencës, auditi dhe outbox-i përfshihen në të njëjtin transaksion. Nuk u aktivizuan retry automatikë për komanda P13.01.

Migrimi 32 shton 11 hyrje me `EXECUTE` vetëm për `hospitalflow_runtime` dhe pesë ndihmëse private. Hyrjet kanë `SECURITY DEFINER`, pronar migrimi dhe `search_path = pg_catalog, pg_temp`. Tabelat, kufizimet, rolet, lejet dhe politikat RLS vazhdojnë të përdorin katalogët ekzistues. [SQL i migrimit](../../backend/prisma/migrations/20261206140000_integrate_emergency_team_resource_readiness_contracts/migration.sql) · [Kontratat e backend-it me PostgreSQL](backend-database-contracts.md)


## Matrica e pranimit P13.01

Identifikuesit lidhen me formulimet në katalogun e mësipërm. A–H janë skenarët PostgreSQL me HTTP dhe identitet sintetik. Testi i roleve, projeksioneve dhe rezervimit të gabuar është prova në bazën e saktë P12. [Skenarët A–H dhe komunikimi](../../backend/test/database/emergency-team.db-spec.ts) · [HTTP E2E](../../backend/test/emergency-team.e2e-spec.ts) · [Njësia](../../backend/src/modules/emergency-team/team-contracts.spec.ts) · [Baza P12](../../backend/test/database/emergency-team-baseline.db-spec.ts)

| Kriteri | Implementimi dhe kontrata HTTP → SQL | Lejet efektive | Konteksti | Prova pozitive | Prova negative dhe garancia | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ETC-TEAM-01 | `EmergencyTeamModule`. Të 32 kontratat e tabelës HTTP–SQL. | Lejet përkatëse të çdo operacioni. | Bearer, spital aktiv, lejet efektive dhe transaksion i besuar. | HTTP inventarizon 32 kontratat me metadata dhe idempotencë. DB mbulon përgjigjet e 32 veprimeve. | HTTP anonimi dhe lejet e pamjaftueshme refuzohen. Provat e nisjes kontrollojnë rrugët e testit dhe Swagger. | PASS | API backend. |
| ETC-TEAM-02 | `GET /cases` dhe `GET /cases/{incomingId}` → `list_receiving_cases`, `read_receiving_case`. | `emergency.incoming.read`. | Departamenti aktual për radhën. Operatori aktual për të dhënat e misionit. | A sheh ofertën me `mission:null` dhe misionin e lidhur pas konfirmimit. | A refuzon departamentin e palidhur, spitalin tjetër dhe anëtarin pa caktim aktiv. | PASS | Radha përmban vetëm oferta dhe raste aktive të konfirmuara. |
| ETC-TEAM-03 | `POST …/offer-response` → `change_incoming`. P12 `/sharing` → `offer_incoming`. | `emergency.incoming.acknowledge`. P12 `emergency.sharing.manage`. | Spitali, departamenti, dërguesi, rasti, misioni dhe destinacioni efektiv përputhen. | A hap kontekstin vetëm pas konfirmimit. E krijon grant të ri pas devijimit. | A refuzon gjurmimin para konfirmimit. E refuzon grantin e vjetër dhe grantin e spitalit tjetër. | PASS | Granti hap koordinimin operacional të destinuar. |
| ETC-TEAM-04 | `GET …/tracking` → `track_incoming`. Burimet e P11.02 `/location` dhe `/eta`. | `emergency.incoming.acknowledge`. | Granti aktiv, koordinatori ose anëtari i konfirmuar, misioni dhe destinacioni aktual. | A provon që një mostër më e vjetër nuk zëvendëson pozicionin efektiv. ETA ruan burimin dhe kohën UTC. | A mohon gjurmimin para konfirmimit. E pas devijimit. | PASS | Koordinatat dhe ETA e provës janë sintetike. |
| ETC-TEAM-05 | `GET /personnel` dhe `POST /availability` → `list_receiving_personnel`, `declare_availability`. | `emergency.team.assign` për lexim dhe `emergency.team.acknowledge` për deklarim. | Staf i departamentit, role emergjente dhe deklarata më e fundit me afat aktiv. | B sheh mjekun dhe infermierin e disponueshëm me përgjegjësitë e dalluara. | B refuzon departamentin tjetër dhe infermierin pa rol emergjent. Njësia refuzon kohën pa offset. | PASS | Deklarata skadon brenda 24 orëve. Rekordi i licencës mbetet institucional. |
| ETC-TEAM-06 | `POST /teams` dhe `POST …/team-assignments` → `configure_team`, `assign_team`. | `emergency.resources.configure` dhe `emergency.team.assign`. | Konfigurimi nga administratori lokal. Alokimi nga operatori i grantit të konfirmuar. | B alokon roster-in aktiv dhe e zëvendëson me një të dytë. | B refuzon alokimin nga administratori me lejen e konfigurimit dhe stafin e zënë. | PASS | Rrjedha përdor ekipet e konfiguruara të Emergency. |
| ETC-TEAM-07 | `POST /teams/{teamId}/members` dhe `GET …/team-assignments/{assignmentId}/members` → `configure_member`, `list_receiving_members`. | `emergency.resources.configure` dhe `emergency.incoming.read`. | Përgjegjësi nga profili emergjent dhe departamenti. Leximi nga operatori i rastit për caktimin e saktë. | B provon rolet `PHYSICIAN` dhe `NURSE` dhe lidhjen me stafin. | B refuzon staf të palidhur, përgjegjësi pa rol dhe ID caktimi të një rasti tjetër. | PASS | Kompetenca institucionale verifikohet jashtë API-së. |
| ETC-TEAM-08 | `POST …/team-acknowledgements` → `acknowledge_team`. | `emergency.team.acknowledge`. | Anëtari me caktim të hapur, roster aktiv dhe version të pritshëm. | B konfirmon nga mjeku dhe infermieri dhe lexon kohën e secilit. | B refuzon konfirmimin nga departamenti i palidhur. D provon që konfirmimi i pjesshëm nuk mjafton. | PASS | Konfirmimi lidhet me caktimin aktual. |
| ETC-TEAM-09 | `GET …/resources` dhe `GET …/room-reservations` → `list_receiving_resources`, `list_receiving_reservations`. | `emergency.team.assign` dhe `emergency.incoming.read`. | Topologji aktive, departament dhe grant. Kursori përfshin llojin dhe rastin. | B–D kthejnë ekipet, dhomat, provat dhe specialistët. H tregon okupimin. | G refuzon kursoret e huaja ose me filtër të zëvendësuar. H konfirmon dhomën e zënë. | PASS | Disponueshmëria është pamje e çastit. Komanda e verifikon përsëri. |
| ETC-TEAM-10 | `POST …/room-reservations` → `reserve_receiving_room`, `reserve_room`. | `emergency.room.reserve`. | Operator i grantit, hartëzim aktiv dhe dhomë e lirë në kontrollin Care dhe Emergency. | C prodhon vetëm një rezervim aktiv. H verifikon pritjen e lock-ut ndaj Care. | C refuzon alokimin konkurrues. H refuzon dhomën pasi Care konfirmon okupimin. | PASS | Rezervimi operacional nuk vendos shtrat ose bllokim klinik të Care. |
| ETC-TEAM-11 | `POST …/team-assignments`, `POST …/room-reservations` me `replace`, `POST …/resource-releases` → `assign_team`, `reserve_receiving_room`, `release_receiving_resources`. | `emergency.team.assign` dhe `emergency.room.reserve` kur veprimi prek dhomën. | I njëjti grant i konfirmuar, burimet aktuale dhe versioni i pritshëm. | B ruan ekipin e liruar në histori. C zëvendëson dhomën në mënyrë atomike. | C ruan rezervimin e vjetër dhe gjendjen e auditit/outbox pas konfliktit. E mohon lirimin e grantit të vjetër. | PASS | Historia lexohet brenda kontekstit të autorizuar. Rreshtat e vjetër ruhen pas revokimit. |
| ETC-TEAM-12 | `POST /preparation-definitions`, `POST …/preparations` dhe `POST …/preparations/{preparationId}/evidence` → `configure_preparation`, `assign_preparation`, `record_preparation`. | `emergency.resources.configure`, `emergency.team.assign`, `emergency.team.acknowledge` dhe `emergency.room.prepare` ose `emergency.equipment.prepare`. | Përkufizimi lokal, caktimi dhe dhoma aktuale, autori i provës duhet të jetë anëtari i caktuar. | D ruan provat ROOM dhe EQUIPMENT pas ripunimit të një dështimi. | D refuzon dëshminë nga autori i papërshtatshëm dhe gatishmërinë pas `FAILED`. | PASS | Evidenca sintetike verifikon lifecycle-in. Gjendja fizike e pajisjes mbetet për verifikim operacional. |
| ETC-TEAM-13 | `POST …/readiness`, `GET …/history` dhe `GET /cases/{incomingId}` → `confirm_readiness`, `list_receiving_history` dhe `read_receiving_case`. | `emergency.readiness.confirm` dhe `emergency.incoming.read`. | Anëtar i konfirmuar dhe hash i provave aktive për ekipin, rezervimin, përgatitjen dhe specialistin. | D regjistron gatishmërinë e arritur dhe ngjarjen e atribuuar. | D refuzon prova të paplota dhe tregon `ready:false` pas zëvendësimit të dhomës. | PASS | Vlerësim vetëm për kërkesat e konfiguruara. |
| ETC-TEAM-14 | `POST …/arrivals` → `observe_arrival`. P11.02 `/destination/arrive` → `hospitalflow_ambulance.advance_mission` me `AT_HOSPITAL`. | `emergency.arrival.confirm`. P11.02 `ambulance.mission.execute`. | Operatori aktual dhe fazë aktive e misionit. Vëzhgimi i njeriut ka autor e kohë. | F ruan vëzhgim në `AT_HOSPITAL` me UTC dhe aktor. | F refuzon infermierin e pacaktuar, spitalin tjetër dhe përsëritjen jo-idempotente të vëzhgimit. | PASS | Pranimi dhe transferimi trajtohen në P13.02. |
| ETC-TEAM-15 | P11.02 `POST …/destination` dhe P12 `POST …/sharing/{grantId}/revoke` → ndryshimi ekzistues i destinacionit, `supersede_incoming` dhe `revoke_dispatch_grant`. | `ambulance.destination.manage` dhe `emergency.sharing.manage` siç përcaktohet në P11/P12. | Udhëheqësi i ekuipazhit për destinacionin dhe dispeçeri i rastit për grantin dërgues. | E ruan rreshtat e alokimit të liruar dhe hap kontekst vetëm te pritësi i ri. | E mohon lexim, lirim dhe replay për grantin e vjetër dhe lexim pas revokimit eksplicit. | PASS | Ruhet semantika ekzistuese e devijimit. |
| ETC-TEAM-16 | `POST …/room-reservations` dhe `POST …/team-assignments` → `reserve_receiving_room`, `assign_team`. | `emergency.room.reserve` dhe `emergency.team.assign`. | Version burimi i kontrolluar nën bllok dhe indekse ekskluzive ekzistuese. | C verifikon një fitues. G provon dy kërkesa me të njëjtin çelës dhe një efekt. | B refuzon staf tashmë të caktuar. C/G refuzojnë konfliktin e dhomës dhe versionin e vjetër. | PASS | Konsumatori mund të rilexojë dhe të marrë vendim pas një konflikti. |
| ETC-TEAM-17 | `POST …/arrivals`, `POST …/room-reservations`, P12 `POST …/close` → `observe_arrival`, `reserve_receiving_room`, `close_case`. | `emergency.arrival.confirm`, `emergency.room.reserve` dhe `emergency.case.close`. | Kontekste të ndryshme për pritjen, Care dhe dispeçerinë. Kujdestaria përcaktohet nga misioni. | F/H krahasojnë gjendjen e misionit, pacientëve, episodeve, Hygiene dhe Equipment. | F refuzon mbylljen e parakohshme. H refuzon rezervimin mbi okupim të Care. | PASS | Identiteti, episodet dhe transferimi i pritësit varen nga P13.02. |
| ETC-TEAM-18 | Të gjitha rrugët `EmergencyTeam` dhe hyrjet e kufizuara `hospitalflow_emergency`. | Lejet përkatëse të tabelës së kontratave. | Subjekt dhe anëtarësi aktive, rol, departament, spital, grant dhe lidhje e saktë e burimit. | A dhe B marrin vetëm projeksionet e lejuara. Testi i katalogut verifikon RLS dhe principalet. | E/G mohojnë grantet, kursorin e huaj dhe anëtarësinë e pezulluar. DB mohon leximin e tabelës dhe thirrjen e ndihmëses private. | PASS | Privatësia verifikohet me të dhëna sintetike. |
| ETC-TEAM-19 | `POST …/room-reservations`, `POST …/resource-releases` dhe `POST …/messages/{messageId}/acknowledge` → wrapper-at e migrimit 32 dhe shkrimet native Workflow. | Lejet e dhomës, ekipit dhe komunikimit sipas tabelës. | Komanda kontrollon kontekstin para replay. Përdor parametra dhe idempotencën e PostgreSQL brenda transaksionit. | C/G provojnë commit njëherësh të rezervimit, auditit, outbox-it dhe çelësit. Mesazhi riprodhon të njëjtën ID. | C provon rollback në zëvendësim. G mohon payload-in e ndryshuar dhe replay pas pezullimit. | PASS | Transporti i outbox-it dhe retry i klientit kanë kontratat e tyre. |
| ETC-TEAM-20 | `EmergencyTeamModule`, 32 kontratat në OpenAPI dhe migrimi 32. | Inventar i lejeve, grant vetëm për runtime. | Artefakt me varësi prodhimi, PostgreSQL 18 dhe HTTPS sintetik. P13.02 ka hyrje dhe parakushte të veçanta. | Regresioni i ndarë në njësi, HTTP dhe PostgreSQL, krahasimi i inventarit, deploy/diff, prova e artefaktit dhe auditimet. | OpenAPI kundërshton devijimet. Provat kërkojnë mungesën e Swagger dhe të rrugëve të dorëzimit e testit. | PASS | Përdorim i verifikuar në mjedis të izoluar. |

## Dorëzimi i kontratës për P13.02

- Raporti pritës klinik duhet të përdorë `prehospital_projection` për grantin, misionin dhe destinacionin aktual me `emergency.handover.review` dhe anëtar të konfirmuar. Treguesit e gatishmërisë dhe GPS/ETA të P13.01 nuk japin autoritet klinik.
- `review_handover` lidh mjekun ose infermierin e caktuar dhe të konfirmuar me dorëzimin e dorëzuar të P11.02 dhe versionin aktual të dorëzimit e të hyrjes. Sqarimi nga ekuipazhi duhet të ruajë `crew_coordination` dhe `clarify_handover` në përputhje me kontratën ekzistuese të sqarimit të P11.02. Përgjigjja e koordinimit krijon revizion të ri dhe kërkon rishikim të revizionit efektiv.
- `accept_handover` kërkon mjekun emergjent të konfirmuar, `emergency.handover.accept` dhe `emergency.responsibility.transfer`. Kërkon rishikim `REVIEWED` nga i njëjti mjek në versionin efektiv, vëzhgim `OBSERVED` dhe sqarime të zgjidhura. Transaksioni i njëjtë krijon ose lidh identitetin sipas rregullit vendas, regjistron episodin Care dhe transferimin e vetëm dhe shkruan audit/outbox. Mes dy spitaleve përdoret identitet lokal i përkohshëm. `receiving_transfer` projekton identifikuesit për mjekun që mori përgjegjësinë me lejen dhe departamentin aktual.
- P11.02 `POST /api/v1/hospitals/ambulances/missions/{missionId}/complete` përdor `complete_transport` me transferim të konfirmuar dhe mbështetje të mbyllur. P12 `POST /api/v1/hospitals/emergency-dispatch/cases/{caseId}/close` përdor `close_case` si veprim të pavarur të dispeçerisë. P13.02 duhet të verifikojë garat ndërmjet revokimit, revizionit, pranimit, transferimit, përfundimit dhe mbylljes. [Kontrata P02.09](emergency-coordination.md) · [Dorëzimi P11.02](ambulance-transport-handover-api.md) · [API-ja P12](emergency-dispatch-api.md)


## Inventari i ndryshimeve të P13.01

| Sipërfaqja | P12 | P13.01 |
| --- | ---: | ---: |
| Operacione HTTP | 243 | 275 |
| Shtigje OpenAPI | 210 | 239 |
| Migrime | 31 | 32 |
| Skema të domenit | 17 | 17 |
| Tabela me RLS | 247 | 247 |
| Politika RLS | 263 | 263 |
| Çelësa të huaj | 634 | 634 |
| Kufizime të tjera | 3 159 | 3 159 |
| Indekse | 849 | 849 |
| Role IAM | 23 | 23 |
| Leje | 340 | 340 |
| Hartëzime rol–leje | 778 | 778 |
| Funksione runtime | 492 | 503 |
| Funksione identity sync | 5 | 5 |
| Funksione notification worker | 9 | 9 |
| Lidhje transaksionesh | 184 | 216 |

### Skedarët e krijuar

- `backend/prisma/migrations/20261206140000_integrate_emergency_team_resource_readiness_contracts/migration.sql`
- `backend/src/modules/emergency-team/emergency-team.module.ts`
- `backend/src/modules/emergency-team/team-contracts.ts`
- `backend/src/modules/emergency-team/team-commands.controller.ts`
- `backend/src/modules/emergency-team/team-commands.service.ts`
- `backend/src/modules/emergency-team/team-reads.controller.ts`
- `backend/src/modules/emergency-team/team-reads.service.ts`
- `backend/src/modules/emergency-team/team-contracts.spec.ts`
- `backend/test/database/emergency-team-baseline.db-spec.ts`
- `backend/test/database/emergency-team.db-spec.ts`
- `backend/test/emergency-team.e2e-spec.ts`
- `backend/test/support/emergency-team-operations.ts`
- `docs/architecture/emergency-team-resource-readiness-api.md`

### Skedarët e përditësuar nga baza lokale P12

- `AGENTS.md`, `backend/prisma/migrations/README.md`, `backend/scripts/inspect-transaction-bindings.mjs`, `backend/src/app.module.ts`.
- Në `backend/test/database/` u përditësuan `ambulance-management.db-spec.ts`, `ambulance-transport.db-spec.ts`, `ambulance.db-spec.ts`, `appointment-management.db-spec.ts`, `appointment.db-spec.ts`, `authorization.db-spec.ts`, `care.db-spec.ts`, `cleaning-management.db-spec.ts`, `communication.db-spec.ts`, `coordination.db-spec.ts`, `database-integration.db-spec.ts`, `doctor-management.db-spec.ts`, `emergency.db-spec.ts`, `hospital.db-spec.ts`, `identity-sync.db-spec.ts`, `laboratory.db-spec.ts`, `nursing.db-spec.ts`, `nutrition.db-spec.ts`, `patient-management.db-spec.ts`, `pharmacy.db-spec.ts`, `postgres-fixture.ts`, `radiology.db-spec.ts`, `workflow.db-spec.ts`, `emergency-dispatch.db-spec.ts`.
- Në `backend/test/support/` u përditësuan `compiled-api-runtime.ts`.
- Në `backend/test/` u përditësuan `ambulance-management.e2e-spec.ts`, `ambulance-transport.e2e-spec.ts`, `appointment-management.e2e-spec.ts`, `cleaning-management.e2e-spec.ts`, `doctor-management.e2e-spec.ts`, `nursing.e2e-spec.ts`, `openapi.e2e-spec.ts`, `patient-management.e2e-spec.ts`.
- Në `docs/architecture/` u përditësuan `backend-database-contracts.md`, `database-integration.md`, `database-operation-manifest.json`, `emergency-coordination-traceability.md`, `openapi.json`, `overview.md`.

Ndryshimet në testet ekzistuese përditësojnë inventarin global, ndërsa prova inkrementale e P12 vazhdon të verifikojë migrimin 31 në pozicionin historik. Hash-et e të dy skedarëve mobile dhe të skedarëve prodhues të P12 u verifikuan ndaj kopjes fillestare. Atributi `text: unset` mbulon të 32 migrimet.


## Validimi përfundimtar

**P13.01 — PASS në mjedisin inxhinierik të izoluar.** Inventari krahasoi çdo emër testi dhe skedar, me numrin e shfaqjeve, kundrejt raporteve P12. Të 1 236 testet e mëparshme vazhdojnë të kalojnë. 23 testet e reja përfshijnë dy provat e boshllëqeve në bazën P12. Provat e artefaktit numërohen një herë, brenda grupit PostgreSQL.

| Regresioni | P12 | P13.01 kaluan | Dështuan | U anashkaluan | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: |
| Njësi | 276 | 282 | 0 | 0 | 28 |
| HTTP E2E | 246 | 250 | 0 | 0 | 21 |
| PostgreSQL 18.0 | 714 | 727 | 0 | 0 | 35 |
| Gjithsej | 1 236 | 1 259 | 0 | 0 | 84 |

Të 243 kontratat e mëparshme HTTP dhe komponentët OpenAPI u krahasuan objekt për objekt. Të 32 kontratat P13.01 kthyen përgjigje të verifikuara me OpenAPI nga artefakti i kompajluar dhe autentikimi sintetik. `/health` dhe `/health/ready` kthyen `200`. Swagger, sonda e testeve dhe rruga e dorëzimit të kontrolluar kthyen `404`. Lockfile-i i artefaktit instalohet me 132 paketa prodhimi. Të 1 209 skedarët e kompajluar përputhen në SHA-256. SHA-256 e inventarit të renditur është `d702c5c21d90637592cb4831433da7c45ddd41ba0c0b08b264df39e0f09ab4c1`. Cache-i inkremental i kontrollit TypeScript nuk është pjesë e inventarit të kompajluar.

### Komandat dhe kodet e daljes

Komandat e backend-it u ekzekutuan në `backend/` dhe TypeScript mobile në `mobile/`. Në tabelë `$proofRoot` identifikon direktorinë e izoluar të provave, `$p12ProofRoot` direktorinë e raporteve P12 dhe `$artifact` nënfolderin `artifact-verified`. PostgreSQL dhe ofruesi HTTPS u nisën në loopback. Për regresionin PostgreSQL `HOSPITALFLOW_P1301_RUNTIME_ARTIFACT` tregoi te artefakti i verifikuar dhe `POSTGRES_BIN` te instalimi PostgreSQL 18.

| Kontrolli | Komanda e ekzekutuar | Kodi dhe rezultati |
| --- | --- | --- |
| Build dhe gjenerimi Prisma | `npm.cmd run build` me `npm run prisma:generate` nga `prebuild` | 0. Prisma Client 7.10.1 dhe build NestJS. |
| Validimi Prisma | `npm.cmd run prisma:validate` | 0. |
| Njësi | `node node_modules/vitest/vitest.mjs run --maxWorkers 3 --reporter=dot --reporter=json --outputFile "$proofRoot/p1301-unit-final.json"` | 0. 282 kaluan. |
| HTTP | `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter=dot --reporter=json --outputFile "$proofRoot/p1301-http-final.json"` | 0. 250 kaluan. |
| PostgreSQL | `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 3 --reporter=dot --reporter=json --outputFile "$proofRoot/p1301-postgres-final.json"` | 0. 727 kaluan, përfshirë 32 veprimet nga artefakti. |
| Lint | `npm.cmd run lint` | 0. Pa paralajmërime në xhiron përfundimtare. |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit` në backend dhe mobile | 0 për të dy. |
| Migrime | `prisma migrate deploy` nga fixture-at, me `--config` kur baza ndërtohet deri në migrimin 31 | 0. Deploy i pastër, inkremental mbi P12 të populluar dhe përsëritje. 31 hash-et historike përputhen. |
| Prisma diff | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` në cluster të restauruar | 0. Asnjë diferencë. |
| Backup dhe restore | `pg_dump` dhe `pg_restore` nga prova PostgreSQL | 0 për të dy. 11 krahasime të normalizuara. |
| OpenAPI | `node scripts/openapi.mjs generate`, `node scripts/openapi.mjs validate`, `node scripts/openapi.mjs check` | 0 për të tre. OpenAPI 3.1.2 dhe përputhje me DTO-të dhe autorizimin e runtime-it. |
| Katalogu dhe lidhjet | `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 për të dy. 340 leje dhe 216 lidhje. |
| Artefakti | `npm.cmd run prepare:runtime -- "$artifact"` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache "$npmCache"` | 0 për të dy. Vetëm varësitë runtime. |
| Auditimet | `npm.cmd audit --registry=https://registry.npmjs.org --json` dhe `npm.cmd audit --omit=dev --registry=https://registry.npmjs.org --json` | 0 për të dy. Zero gjetje në secilin. |
| Krahasimi P12 | `node "$proofRoot/verify-p1301.mjs" "$proofRoot" "$p12ProofRoot" final` | 0. Kontrolli i testeve, OpenAPI, skedarëve, migrimeve, artefaktit dhe katalogut. |
| Git | `git diff --check` dhe `git status --short --branch --untracked-files=all` | 0 për të dy. Ndryshimet në workspace mbeten lokale me staging bosh. |
| Integriteti Git | `git fsck --full --strict` dhe `git fsck --full --strict --no-dangling` | Përkatësisht 1 dhe 2 në kopjen lokale. Raportohet pema kanonike e zbrazët, `4b825dc642cb6eb9a060e54bf8d69288fbee4904`. |
| Integriteti i arritshëm Git | `git fsck --connectivity-only --no-reflogs --no-dangling HEAD` dhe `git rev-list --all --objects --missing=print` | 0 dhe 0. Pa objekte të mungura në historikun e arritshëm. |
| Integriteti i plotë me objektin kanonik | `git fsck --full --strict --no-dangling` me `GIT_OBJECT_DIRECTORY` të përkohshëm dhe me objektet lokale si alternates | 0. Objekti u shtua vetëm në direktorinë e provës, jashtë `.git`. |

### Dështimet e vërejtura dhe korrigjimet

- Testi i bazës P12 riprodhoi rezervimin e dhomës me okupim aktiv nga rutina native dhe mungesën e vazhdimit me kursor në projektimet e pritjes. Migrimi 32 shtoi kontrollin e okupimit pas bllokimit të hartëzimit dhe projeksionet e kufizuara.
- Në xhiron fillestare, krahasimi i provës së përgatitjes e trajtoi DTO-në me fusha shtesë të dokumentuara si objekt me fusha fikse. Pas dështimit, skenari pasues gjeti ekipin e rastit të mëparshëm ende të caktuar. Krahasimi kontrollon fushat e provës dhe validuesi OpenAPI vazhdon të kontrollojë përgjigjen e plotë. Xhiroja pasuese konfirmoi edhe lirimin ndërmjet skenarëve.
- Fixture-i i okupimit tentoi të krijojë një episod tashmë aktiv. Trigger-i Care e refuzoi. Episodi sintetik tani fillon `REGISTERED` dhe përdor `transition_encounter` dhe `move_encounter` me principalin runtime. Testi konfirmoi pritjen e bllokimit të hartëzimit dhe refuzimin e rezervimit pas commit-it të Care.
- Kontrolli i artefaktit izoloi cache-in inkremental `tsconfig.tsbuildinfo` të krijuar nga TypeScript pas kopjimit të `dist`. Skedarët e kompajluar u verifikuan bajt për bajt. Kontrolli i Git-it u përsërit në një direktori të përkohshme me objektin e pemës së zbrazët, pa ndryshuar `.git`.

### Gjendja e dorëzimit

Dega `feature/hospitalflow-one-architecture` qëndron te `bae1b57412fbb35da5850972f1ff562ad0b38879` me staging bosh. Puna e P12 dhe P13.01 ndodhet në workspace lokal. Të dhënat dhe provat e P13.01 janë sintetike. Validimi i burimeve fizike, përdorimi klinik dhe shërbimet reale të emergjencës mbeten për fushëveprimin përkatës.

ZIP-i i kontratave P11 ekziston si `HospitalFlow-One-P11-Contracts-bae1b574.zip` me SHA-256 `d061914be05e0007fd4dc87a4e59932554c3ebf320d68cb6940c3b0dc9b4e63a`. Statusi i publikimit të P11 mbetet `PENDING_NETWORK`. Kontratat dhe parakushtet e P13.02 janë dokumentuar më sipër.


## Lidhja me kontratën P13.02

API-ja e dorëzimit përdor grantin efektiv, caktimin e konfirmuar dhe vëzhgimin e mbërritjes të dokumentuar më sipër. Rishikimi klinik, revizionet dhe transferimi kanë kontratat e tyre nën prefiksin e ekipit pritës. [API-ja P13.02](emergency-handover-responsibility-transfer-api.md) · [Matrica e konsoliduar](emergency-team-backend-acceptance.md)
