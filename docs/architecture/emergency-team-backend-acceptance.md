# P13 — Pranimi i konsoliduar i backend-it Emergency Team Connect

Ky raport mbulon 20 kriteret ETC-TEAM të P13.01 dhe 20 kriteret ETC-HAND të P13.02. Identifikuesit inxhinierikë kanë katalogë të veçantë nga ETC-01–ETC-15. Te tabelat e API-ve gjenden SQL, lejet efektive, konteksti dhe kufizimi për secilin kriter. [P13.01](emergency-team-resource-readiness-api.md) · [P13.02](emergency-handover-responsibility-transfer-api.md)

## Kriteret inxhinierike

| Kriteri i saktë | Prova | Statusi |
| --- | --- | --- |
| ETC-TEAM-01 — Production Emergency Team Connect module. | HTTP inventarizon 32 kontratat me metadata dhe idempotencë. DB mbulon përgjigjet e 32 veprimeve. HTTP anonimi dhe lejet e pamjaftueshme refuzohen. Provat e nisjes kontrollojnë rrugët e testit dhe Swagger. | PASS |
| ETC-TEAM-02 — Authorized incoming Emergency case retrieval. | A sheh ofertën me `mission:null` dhe misionin e lidhur pas konfirmimit. A refuzon departamentin e palidhur, spitalin tjetër dhe anëtarin pa caktim aktiv. | PASS |
| ETC-TEAM-03 — Receiving hospital and destination context integrity. | A hap kontekstin vetëm pas konfirmimit. E krijon grant të ri pas devijimit. A refuzon gjurmimin para konfirmimit. E refuzon grantin e vjetër dhe grantin e spitalit tjetër. | PASS |
| ETC-TEAM-04 — Authorized GPS and ETA presentation contracts. | A provon që një mostër më e vjetër nuk zëvendëson pozicionin efektiv. ETA ruan burimin dhe kohën UTC. A mohon gjurmimin para konfirmimit. E pas devijimit. | PASS |
| ETC-TEAM-05 — Eligible Emergency personnel retrieval. | B sheh mjekun dhe infermierin e disponueshëm me përgjegjësitë e dalluara. B refuzon departamentin tjetër dhe infermierin pa rol emergjent. Njësia refuzon kohën pa offset. | PASS |
| ETC-TEAM-06 — Authorized Emergency team allocation. | B alokon roster-in aktiv dhe e zëvendëson me një të dytë. B refuzon alokimin nga administratori me lejen e konfigurimit dhe stafin e zënë. | PASS |
| ETC-TEAM-07 — Staff assignment and professional responsibility integrity. | B provon rolet `PHYSICIAN` dhe `NURSE` dhe lidhjen me stafin. B refuzon staf të palidhur, përgjegjësi pa rol dhe ID caktimi të një rasti tjetër. | PASS |
| ETC-TEAM-08 — Authorized staff acknowledgement. | B konfirmon nga mjeku dhe infermieri dhe lexon kohën e secilit. B refuzon konfirmimin nga departamenti i palidhur. D provon që konfirmimi i pjesshëm nuk mjafton. | PASS |
| ETC-TEAM-09 — Authorized room and resource availability retrieval. | B–D kthejnë ekipet, dhomat, provat dhe specialistët. H tregon okupimin. G refuzon kursoret e huaja ose me filtër të zëvendësuar. H konfirmon dhomën e zënë. | PASS |
| ETC-TEAM-10 — Exclusive room and resource reservation integrity. | C prodhon vetëm një rezervim aktiv. H verifikon pritjen e lock-ut ndaj Care. C refuzon alokimin konkurrues. H refuzon dhomën pasi Care konfirmon okupimin. | PASS |
| ETC-TEAM-11 — Authorized allocation replacement and historical preservation. | B ruan ekipin e liruar në histori. C zëvendëson dhomën në mënyrë atomike. C ruan rezervimin e vjetër dhe gjendjen e auditit/outbox pas konfliktit. E mohon lirimin e grantit të vjetër. | PASS |
| ETC-TEAM-12 — Mandatory preparation and readiness evidence. | D ruan provat ROOM dhe EQUIPMENT pas ripunimit të një dështimi. D refuzon dëshminë nga autori i papërshtatshëm dhe gatishmërinë pas `FAILED`. | PASS |
| ETC-TEAM-13 — Authoritative Emergency team readiness determination. | D regjistron gatishmërinë e arritur dhe ngjarjen e atribuuar. D refuzon prova të paplota dhe tregon `ready:false` pas zëvendësimit të dhomës. | PASS |
| ETC-TEAM-14 — Authorized patient arrival registration. | F ruan vëzhgim në `AT_HOSPITAL` me UTC dhe aktor. F refuzon infermierin e pacaktuar, spitalin tjetër dhe përsëritjen jo-idempotente të vëzhgimit. | PASS |
| ETC-TEAM-15 — Destination diversion and sharing-grant revocation integrity. | E ruan rreshtat e alokimit të liruar dhe hap kontekst vetëm te pritësi i ri. E mohon lexim, lirim dhe replay për grantin e vjetër dhe lexim pas revokimit eksplicit. | PASS |
| ETC-TEAM-16 — Concurrent allocation and expected-version protection. | C verifikon një fitues. G provon dy kërkesa me të njëjtin çelës dhe një efekt. B refuzon staf tashmë të caktuar. C/G refuzojnë konfliktin e dhomës dhe versionin e vjetër. | PASS |
| ETC-TEAM-17 — Patient custody, receiving authority and cross-domain safeguards. | F/H krahasojnë gjendjen e misionit, pacientëve, episodeve, Hygiene dhe Equipment. F refuzon mbylljen e parakohshme. H refuzon rezervimin mbi okupim të Care. | PASS |
| ETC-TEAM-18 — Contextual authorization, privacy and hospital isolation. | A dhe B marrin vetëm projeksionet e lejuara. Testi i katalogut verifikon RLS dhe principalet. E/G mohojnë grantet, kursorin e huaj dhe anëtarësinë e pezulluar. DB mohon leximin e tabelës dhe thirrjen e ndihmëses private. | PASS |
| ETC-TEAM-19 — Transactional, idempotency, audit and outbox integrity. | C/G provojnë commit njëherësh të rezervimit, auditit, outbox-it dhe çelësit. Mesazhi riprodhon të njëjtën ID. C provon rollback në zëvendësim. G mohon payload-in e ndryshuar dhe replay pas pezullimit. | PASS |
| ETC-TEAM-20 — Production API, OpenAPI, complete regression and P13.02 handoff. | Regresioni i ndarë në njësi, HTTP dhe PostgreSQL, krahasimi i inventarit, deploy/diff, prova e artefaktit dhe auditimet. OpenAPI kundërshton devijimet. Provat kërkojnë mungesën e Swagger dhe të rrugëve të dorëzimit e testit. | PASS |
| ETC-HAND-01 — Production receiving handover and responsibility-transfer APIs. | HTTP inventarizon shtatë operacionet dhe provat e runtime-it i ekzekutojnë nga artefakti. 401 pa identitet dhe 403 pa një nga dy lejet e pranimit. Rrugët e testit dhe Swagger kthejnë 404. | PASS |
| ETC-HAND-02 — Authorized receiving handover inbox and retrieval. | A kthen misionin e dorëzuar për mjekun dhe infermierin e caktuar. A kthen radhë boshe para dërgimit dhe pas transferimit. G refuzon burimin e grantit të vjetër. | PASS |
| ETC-HAND-03 — Handover evidence and current destination integrity. | A kthen saktësimin efektiv dhe identifikuesit e grantit të saktë. A refuzon korrigjimin e evidencës paraspitalore pas dërgimit. G refuzon destinacionin e vjetër. | PASS |
| ETC-HAND-04 — Authorized receiving review creation. | A regjistron rishikimin e mjekut dhe infermierit me autor të dallueshëm. G refuzon replay pas zëvendësimit dhe HTTP refuzon autor të furnizuar në payload. | PASS |
| ETC-HAND-05 — Versioned receiving review evidence. | B ruan tre revizionet, përgjigjet dhe rishikimet e mëparshme në histori. B refuzon përdorimin e një kursori rishikimi në koleksion tjetër dhe rishikimin me version të vjetër. | PASS |
| ETC-HAND-06 — Structured clarification lifecycle. | B provon `UNABLE_TO_CLARIFY` dhe `EVIDENCE_REVIEWED` në revizione të reja. B refuzon versionin e gabuar të hyrjes. HTTP refuzon arsye jashtë DTO-së. | PASS |
| ETC-HAND-07 — Effective-review version protection. | B lejon pranim të revizionit 3 pas rishikimit të tij. B refuzon rishikim dhe pranim të revizionit të vjetër, si dhe pranim të revizionit të ri pa rishikimin e tij. | PASS |
| ETC-HAND-08 — Mandatory clarification and acceptance prerequisites. | A dhe B kryejnë pranim me parakushtet native. B refuzon pranim pa mbërritje, pas deferral-it, me sqarim të hapur dhe me `UNABLE_TO_CLARIFY`. | PASS |
| ETC-HAND-09 — Independent receiving clinical authority. | A pranon pasi mjeku regjistron rishikimin e vet. A refuzon infermierin dhe mjekun me rishikim të bërë nga një autor tjetër. G refuzon pas zëvendësimit. | PASS |
| ETC-HAND-10 — Authorized receiving acceptance. | A kthen ID-në e transferimit dhe `GET …/transfer` e verifikon. A refuzon pranimin para rishikimit. E refuzon versionin konkurrues. | PASS |
| ETC-HAND-11 — Same-hospital patient identity integrity. | C ruan të njëjtën ID të verifikuar dhe regjistron episod të ri. C vërteton numër të pandryshuar pacientësh. DTO refuzon ID të imponuar nga klienti. | PASS |
| ETC-HAND-12 — Cross-hospital patient identity and information-sharing integrity. | D krijon pacient lokal `TEMPORARY` dhe episodin e tij. D vërteton ID të ndryshme, asnjë lidhje llogarie, asnjë verifikim automatik dhe refuzim të spitalit tjetër. | PASS |
| ETC-HAND-13 — Atomic patient custody and responsibility transfer. | A dhe D konfirmojnë kalimin në `TRANSFERRED` vetëm pas regjistrimit të transferimit. F injekton refuzim të commit-it dhe mban `IN_AMBULANCE_CUSTODY`. | PASS |
| ETC-HAND-14 — Receiving Care encounter integration. | C dhe D verifikojnë `REGISTERED`, llojin `EMERGENCY` dhe autorin. C dhe D gjejnë zero vendosje Care nga pranimi. F verifikon rollback të episodit. | PASS |
| ETC-HAND-15 — Concurrent acceptance and duplicate-effect protection. | E merr një transferim, një episod dhe të njëjtin rezultat nga replay i autorizuar. E refuzon kërkesën konkurruese dhe replay pas pezullimit, duke ruajtur një efekt biznesi. | PASS |
| ETC-HAND-16 — Authorized handover and transfer history. | A dhe B lexojnë rishikimet dhe revizionet e ruajtura pas transferimit. D lexon faturën. A refuzon infermierin në arkivin pas transferimit. D refuzon mjekun tjetër dhe tenant-in tjetër. | PASS |
| ETC-HAND-17 — Ambulance completion and Emergency closure independence. | H mbyll misionin pas transferimit dhe zgjidhjes së mbështetjes, pastaj mbyll rastin dhe kryen rikuperimin veçmas. H refuzon mbylljet para kushteve dhe rikuperimin para inspektimit. | PASS |
| ETC-HAND-18 — Contextual authorization, privacy, revocation and hospital isolation. | A–D kufizojnë përgjigjet te misioni dhe identiteti pritës i autorizuar. G ushtron devijim, revokim, zëvendësim dhe pezullim. B refuzon kursorin e zëvendësuar. Provë DB mohon tabelat dhe ndihmësen private. | PASS |
| ETC-HAND-19 — Transactional, idempotency, audit, rollback and cross-domain integrity. | E provon commit dhe idempotencë. F lejon riprovë me çelësin fillestar pasi verifikon rollback-un. F refuzon commit-in dhe verifikon identitetin, episodin, kujdestarinë, rishikimin, ngjarjet, outbox-in dhe çelësin. G refuzon payload-in tjetër me të njëjtin çelës. | PASS |
| ETC-HAND-20 — Production API, OpenAPI, complete regression and consolidated P13 acceptance. | Regresioni, inventarët, migrimet, kontratat OpenAPI, auditimi dhe prova e çdo operacioni të ri. Kontrata HTTP, testet e mëparshme dhe checksum-et krahasohen. Provat verifikojnë mungesën e rrugëve publike të Swagger. | PASS |

Skenarët A–H në rreshtat ETC-TEAM janë provat e P13.01. Skenarët A–H në rreshtat ETC-HAND janë provat e P13.02. Në secilën paketë provat PostgreSQL përdorin rrugët HTTP reale dhe identitet sintetik. [Provat P13.01](../../backend/test/database/emergency-team.db-spec.ts) · [Provat P13.02](../../backend/test/database/emergency-handover.db-spec.ts)

## Gjurmueshmëria e kërkesave origjinale ETC

| Kërkesa origjinale | Sipërfaqja e backend-it dhe evidenca | Varësia jashtë fushës së verifikuar |
| --- | --- | --- |
| ETC-01 — View Hospital Emergency Dashboard. | Radha dhe detajet e rasteve nga P13.01. Radha e dorëzimeve të dërguara nga `GET /handovers` në P13.02. | Paneli dhe përditësimi në kohë reale i ndërfaqes. |
| ETC-02 — Receive Ambulance Pre-Arrival Notification. | `incoming_alerts` dhe `process_alert` në P13.01 për `PRE_ARRIVAL`, marrjen dhe konfirmimin njerëzor. | Shpërndarja e njoftimit dhe prova reale e dorëzimit. |
| ETC-03 — Receive I'm Nearby Alert. | `NEARBY` nga P11.02 dhe konfirmimi për destinacionin efektiv në P13.01. | Pajisjet, pragjet fizike dhe shpërndarja në kohë reale. |
| ETC-04 — Monitor Ambulance GPS and ETA. | P13.01 `GET …/tracking` mbi `track_incoming` dhe evidencën P11.02 të GPS/ETA. | Harta, telemetria dhe routing real. |
| ETC-05 — Review Prehospital Patient Report. | P13.02 `GET …/handover/evidence` mbi `prehospital_projection` dhe `POST …/handover/reviews` mbi `review_handover`. Provat A dhe B mbulojnë korrigjimin dhe rishikimin efektiv. | Qeverisja e përmbajtjes klinike dhe lidhjet me raportet e jashtme. |
| ETC-06 — Review Emergency Staff Availability. | P13.01 deklaron disponueshmërinë dhe lexon stafin e autorizuar me `declare_availability` dhe `list_receiving_personnel`. | Evidenca institucionale e licencës dhe disponueshmërisë reale. |
| ETC-07 — Assign Emergency Response Team. | P13.01 konfigurimi, caktimi, zëvendësimi dhe konfirmimi i ekipit, `assign_team` dhe `acknowledge_team`. Rrjedha A P13.02 përdor këto veprime. | Procedurat e ekipit në institucion. |
| ETC-08 — Confirm Emergency Team Readiness. | P13.01 `confirm_readiness` përdor provat aktuale të ekipit, dhomës, pajisjeve dhe specialistit kur zbatohet. | Pragjet dhe verifikimi fizik i organizatës. |
| ETC-09 — Prepare Emergency Room. | P13.01 `reserve_receiving_room`, evidenca `ROOM` dhe kontrolli i okupimit Care. Rrjedha A P13.02 i përfshin. | Hygiene verifikon pastrimin në lifecycle-in e vet. |
| ETC-10 — Prepare Emergency Equipment. | P13.01 caktimi dhe evidenca `EQUIPMENT`. Prova D në P13.01 verifikon evidencën para gatishmërisë. | Pajisjet fizike dhe administrimi i aseteve mbeten në Equipment. |
| ETC-11 — Request Specialist Assistance. | P13.01 kërkesa, caktimi dhe përgjigjja për specialistin sipas katalogut Care. | Rregullat e profesionit dhe katalogu institucional. |
| ETC-12 — Communicate with Approaching Ambulance. | P13.01 dërgon, lexon dhe konfirmon mesazhe të strukturuara pranë grantit. Prova e hyrjes përdor funksionin vendas të ekuipazhit. | Shpërndarja e jashtme dhe ndërfaqja e ekuipazhit. |
| ETC-13 — Confirm Ambulance Arrival and Receive Patient. | P13.01 `observe_arrival` regjistron vëzhgimin. P13.02 e përdor me dorëzimin e dërguar, rishikimin dhe pranimin për transferim. Provat A, B dhe H. | Verifikimi fizik dhe përdorimi klinik real. |
| ETC-14 — Accept Patient Handover and Transfer Responsibility. | P13.02 `accept_handover` regjistron atomikisht pranimin, identitetin pritës, episodin dhe transferimin. Provat C–F mbulojnë dy rastet e identitetit, garën dhe rollback-un. | Konfirmimi i qeverisjes klinike në institucion. |
| ETC-15 — Coordinate Multiple Incoming Emergency Cases. | P13.01 dhe P13.02 kanë radhë të kufizuara. P13.01 mbron ekskluzivitetin e stafit dhe dhomës, kurse P13.02 mbron efektin unik të transferimit. | Përditësimi i panelit në kohë reale dhe testimi me ngarkesë reale. |

Formulimet vijnë nga katalogu origjinal P02.09. EM-01–EM-12 dhe operacionet e dispeçerisë ruhen në evidencën e P12. [Gjurmueshmëria e P02.09](emergency-coordination-traceability.md) · [Pranimi P12](emergency-dispatch-api.md)

## Dorëzimi për P14.01 Internal Patient Transport

| Fusha | Kontrata që trashëgon P14.01 |
| --- | --- |
| Episodi dhe vendndodhja Care | `receiving_transfer` kthen ID-të lokale vetëm te mjeku pranues. Pranimi Emergency prodhon episod `REGISTERED`. Aktivizimi i autorizuar dhe vendndodhja efektive i përkasin Care. Kontrolli i marrjes së brendshme përdor `encounter_locations` aktuale dhe ID-në e lokacionit të pritshëm. |
| Kujdestaria | Ambulanca mban përgjegjësinë deri te `accept_handover`. Pas transferimit, regjistrimi i pacientit, episodi dhe përgjegjësia pritëse janë të njëjtit transaksion. Udhëtimi i brendshëm përdor evidencën e vet të marrjes, tranzitit, arritjes dhe dorëzimit në `hospitalflow_transport`. |
| Lëvizja e përkohshme | `TEMPORARY` ruan vendosjen dhe shtratin Care. Dalja dhe `RETURN` përdorin veprime dhe caktime të veçanta. Përfundimi i kthimit liron përgjegjësinë e udhëtimit fizik. |
| Transferimi i përhershëm | `PERMANENT / CARE_RELOCATION` përdor planin dhe `apply_transfer` nga klinicisti i autorizuar në destinacion. `move_encounter_internal` ruan bllokimin e vendosjes dhe shtratit. Konflikti ruan vendosjen origjinale. |
| Destinacioni dhe rezervimi | Topologjia Organization, okupimi Care dhe rezervimet aktive Emergency kontrollohen gjatë fazave native. Rezervimi Emergency mbron dhomën dhe ka lifecycle të veçantë nga vendosja. Lexo statusin efektiv të dhomës, mos nxirr disponueshmërinë nga përfundimi i misionit. Lirimi pas transferimit ka kontratën native `release_resources`. Rruga P13.01 për lirimin e ofertës aktive ruan kufirin e vet. |
| Hygiene dhe Workflow | Baza P02.10.02 përdor politikat e destinacionit me evidencë Hygiene të verifikuar dhe të vlefshme. `INTERNAL_TRANSPORT` dhe `INTERNAL_MOVE` përdorin Workflow me kufi të domenit, varësi, historik, audit, outbox dhe idempotencë ekzistuese. |

P13 jep evidencën e izoluar të episodit, kujdestarisë, grantit dhe rezervimit. Hyrjet e transportit të brendshëm dhe validimi i tyre i përkasin P14.01. [Kontrata e transportit të brendshëm P02.10.02](internal-patient-transport.md) · [Episodi dhe vendosja Care](patient-staff-foundation.md)


## Rezultati i konsoliduar

**P13 — PASS në mjedisin inxhinierik të izoluar.** 20 kriteret ETC-TEAM dhe 20 kriteret ETC-HAND janë verifikuar. Krahasimi i regresionit ruan të 1 259 testet P13.01 dhe arrin 1 281 të kaluara, me zero dështime e anashkalime. Hartëzimi ETC përfshin në mënyrë të veçantë ndërfaqen, verifikimin fizik, qeverisjen klinike dhe integrimet e jashtme që mbeten jashtë provës sintetike. [Komandat, migrimi dhe rezultatet](emergency-handover-responsibility-transfer-api.md#validimi-përfundimtar-dhe-gjendja-lokale)
