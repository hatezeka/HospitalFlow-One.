# P11.02 — GPS, transporti, dorëzimi dhe rikuperimi i ambulancës

P11.02 ka statusin **PASS** për të 20 kriteret inxhinierike në fushëveprimin lokal. Paketa shton 31 operacione prodhimi nën `/api/v1/hospitals/ambulances`. Moduli NestJS përdor kontekst të verifikuar të spitalit, leje efektive dhe transaksionin me `hospitalflow_runtime`. Rutinat e Ambulance, Emergency, Care dhe Workflow mbajnë gjendjen dhe përgjegjësinë. [Moduli](../../backend/src/modules/ambulance-transport/ambulance-transport.module.ts) · [OpenAPI](openapi.json)

## Inventari HTTP dhe SQL

Rrugët janë relative ndaj `/api/v1/hospitals/ambulances`. Prefiksi SQL në tabelë është `hospitalflow_ambulance`, përveç atje ku shënohet `hospitalflow_emergency`. Komandat kërkojnë `Idempotency-Key` UUID dhe përgjigjen me identifikuesin e rezultatit. `X-Request-Id` dhe `Cache-Control: no-store` zbatohen për të gjitha operacionet. Faqet kanë maksimum 100 rreshta në HTTP dhe 101 në SQL për verifikimin e vazhdimit.

| HTTP | Operacioni SQL | Leja efektive | Autoriteti |
| --- | --- | --- | --- |
| GET `/missions/{missionId}/location` | `read_transport_position` | `ambulance.location.read` | Caktim dhe turn aktiv. Ekuipazhi i caktuar ose dispatcher-i krijues. |
| GET `/missions/{missionId}/trajectory` | `read_transport_trajectory` | `ambulance.location.read` | I njëjti kufi, me interval të matjeve deri 24 orë dhe kursor të nënshkruar. |
| GET `/missions/{missionId}/scene` | `read_transport_scene` | `ambulance.location.read` | Vendngjarja e misionit me caktim aktiv. |
| GET `/missions/{missionId}/transport` | `read_transport_summary` | `ambulance.mission.read.assigned` ose `ambulance.history.read` | Operacioni sipas caktimit aktual ose historikut të autorizuar. Destinacioni dhe ETA kërkojnë qasje aktive te vendndodhja. |
| GET `/missions/{missionId}/transport-history` | `read_transport_events` | `ambulance.history.read` | Historik i autorizuar me lloje të përcaktuara të ngjarjeve, pa payload-et e brendshme. |
| GET `/missions/{missionId}/patient-encounter` | `read_encounter` | `ambulance.clinical.read` | Vetëm ekuipazhi aktiv me leje klinike në këtë mision. |
| GET `/missions/{missionId}/prehospital-evidence` | `read_transport_evidence` | `ambulance.clinical.read` | I njëjti kontekst klinik, autorësia dhe versionet e evidencës me faqe të kufizuara. |
| GET `/missions/{missionId}/handover` | `read_transport_handover` | `ambulance.clinical.read` | Ekuipazhi klinik aktiv. Gjendja e sqarimit lexohet nga granti i destinacionit aktual. |
| GET `/missions/{missionId}/handover/revisions` | `read_transport_handover_revisions` | `ambulance.clinical.read` | I njëjti ekip klinik dhe ofertë e pranuar për destinacionin aktual. |
| GET `/shifts/{shiftId}/recovery` | `read_transport_recovery` | `ambulance.equipment.inspect` | Ekuipazhi i turnit aktiv me leje inspektimi. |

| HTTP | Operacioni SQL | Leja efektive | Autoriteti | Idempotenca dhe versioni |
| --- | --- | --- | --- | --- |
| POST `/missions/{missionId}/location` | `publish_position` | `ambulance.location.publish` | Ekuipazhi aktiv në fazat e lejuara. Identiteti i mjetit buron nga caktimi. | `amb_position` |
| POST `/missions/{missionId}/scene` | `record_scene` | `ambulance.mission.execute` | Ekuipazhi i caktuar. Lejohen vetëm burimet CREW_REPORT dhe CREW_CONFIRMED. | `amb_scene` · version misioni |
| POST `/missions/{missionId}/scene/arrive` | `advance_mission` | `ambulance.mission.execute` | Ekuipazhi i misionit të nisur, kalimi AT_SCENE. | `amb_mission_advance` · version misioni |
| POST `/missions/{missionId}/patient-encounter` | `register_encounter` | `ambulance.patient.register` | Klinicist me caktim aktiv në vendngjarje. ID ekzistuese kërkon qasje Care. | `amb_encounter` · version misioni |
| POST `/missions/{missionId}/pickup` | `advance_mission` | `ambulance.patient.register` | Udhëheqësi i ekuipazhit, episodi i misionit dhe destinacion aktiv, kalimi PICKED_UP. | `amb_mission_advance` · version misioni |
| POST `/missions/{missionId}/transport/start` | `advance_mission` | `ambulance.mission.execute` | Ekuipazhi aktual pas marrjes, kalimi TRANSPORTING. | `amb_mission_advance` · version misioni |
| POST `/missions/{missionId}/destination` | `set_destination` | `ambulance.destination.manage` | Udhëheqësi në mision aktiv përpara mbërritjes, spital aktiv. | `amb_destination` · version misioni |
| POST `/missions/{missionId}/destination/arrive` | `advance_mission` | `ambulance.mission.execute` | Ekuipazhi aktual, ID e përzgjedhjes efektive, kalimi AT_HOSPITAL. | `amb_mission_advance` · version misioni |
| POST `/missions/{missionId}/eta` | `set_eta` | `ambulance.eta.update` | Ekuipazhi aktual gjatë transportit, destinacion aktiv dhe pasiguri e deklaruar. | `amb_eta` · version misioni |
| POST `/missions/{missionId}/prearrival` | `submit_prearrival` | `ambulance.prearrival.submit` | Udhëheqësi, destinacioni aktual dhe për NEARBY GPS i freskët me saktësi të pranueshme. | `amb_prearrival` · version misioni |
| POST `/missions/{missionId}/prehospital-evidence/assessments` | `record_care` | `ambulance.assessment.record` | Klinicist i misionit. Korrigjimi kërkon të njëjtën kategori, episod dhe autor. | `amb_care` · version misioni |
| POST `/missions/{missionId}/prehospital-evidence/interventions` | `record_care` | `ambulance.intervention.record` | Klinicist i misionit me leje të ndërhyrjes. Të njëjtat kufizime të korrigjimit. | `amb_care` · version misioni |
| POST `/missions/{missionId}/support` | `request_support` | `ambulance.support.request` | Ekuipazhi aktiv dhe lloji ekzistues i mbështetjes. | `amb_support` · version misioni |
| POST `/support-requests/{supportRequestId}/withdraw` | `withdraw_support` | `ambulance.support.request` | Autori i caktuar ose udhëheqësi në misionin e kërkesës. | `amb_support_withdraw` · version misioni |
| POST `/missions/{missionId}/handover/prepare` | `prepare_handover` | `ambulance.handover.submit` | Udhëheqësi, mbërritja e konfirmuar, episodi dhe destinacioni efektiv. | `amb_handover_prepare` · version misioni |
| POST `/missions/{missionId}/handover/submit` | `submit_handover` | `ambulance.handover.submit` | Udhëheqësi, dorëzimi i përgatitur për të njëjtin mision dhe destinacion. | `amb_handover_submit` · version misioni |
| POST `/missions/{missionId}/handover/clarifications` | `clarify_transport_handover` | `ambulance.handover.submit` | Udhëheqësi, versioni i sqarimit, versioni i ofertës dhe ndarja aktuale. | `em_clarify` · version i ofertës dhe i dorëzimit |
| POST `/missions/{missionId}/complete` | `hospitalflow_emergency.complete_transport` | `ambulance.mission.complete` | Udhëheqësi, transferimi i kryer dhe detyrimet e mbyllura. | `em_complete_transport` · version misioni |
| POST `/missions/{missionId}/no-transport` | `advance_mission` | `ambulance.mission.complete` | Udhëheqësi në vendngjarje, pa pacient të marrë dhe pa përgjegjësi aktive. | `amb_mission_advance` · version misioni |
| POST `/shifts/{shiftId}/recovery/inspections` | `inspect_transport_recovery` | `ambulance.equipment.inspect` | Ekuipazhi i turnit dhe mjeti në RECOVERY_REQUIRED. | `amb_recovery_inspection` · version mjeti |
| POST `/shifts/{shiftId}/recovery/confirm` | `confirm_transport_recovery` | `ambulance.readiness.confirm` | Udhëheqësi i turnit, faza e rikuperimit dhe kontrollet e gatishmërisë. | `amb_recovery_confirm` · version mjeti |

## GPS, skena dhe ETA

API-ja pranon koordinata të fundme, gjerësi nga −90 në 90, gjatësi nga −180 në 180, saktësi të deklaruar mbi 0 dhe deri 10 000 m. `measuredAt` pranon offset eksplicit dhe maksimum tri shifra dhjetore. `receivedAt` vjen nga ora e PostgreSQL. Matja duhet të jetë pas fillimit të dritares së caktimit, e cila hapet dy minuta përpara momentit të caktimit. Kufijtë e ruajtjes janë nga 24 orë përpara marrjes deri dy minuta pas saj. Uniciteti zbatohet sipas misionit, autorit dhe kohës së matjes. Roli dhe caktimi merren nga identiteti i verifikuar dhe databaza. Mostra ruan autorin dhe kohët në GPS. Publikimi në outbox shoqëron ngjarjet operative përkatëse. Përmbajtja e këtyre ngjarjeve kufizohet në referenca të kontrolluara.

Leximi efektiv përjashton matjet pas çastit të kontrollit dhe shënon si të vjetër një matje mbi 60 sekonda. Raportet me vonesë ruhen në historik. Trajektorja përdor `[from, to)` me interval deri 24 orë dhe rend zbritës sipas `measured_at`, `received_at` dhe UUID. Kursorët e nënshkruar lidhin subjektin, anëtarësinë, spitalin, misionin, intervalin dhe rendin. PostgreSQL gjen kohën e marrjes së ankorës së pandryshueshme para se të vazhdojë faqen. Caktimi dhe turni aktiv kontrollohen për çdo lexim GPS dhe vendngjarje.

`NEARBY` është deklarim manual i udhëheqësit gjatë transportit. Përdor pozicionin efektiv deri në 60 sekonda me saktësi të deklaruar deri në 100 m. Pragu 100 m i përket saktësisë së raportuar. Kjo kontratë e aplikon deklarimin manual pa llogaritje largësie. Koha e parashikuar lidhet me përzgjedhjen e destinacionit dhe pasigurinë e deklaruar nga ekuipazhi. ETA efektive kërkon transport aktiv, destinacion aktiv, moshë deri pesë minuta dhe një kohë mbërritjeje ende në të ardhmen ose në çastin e leximit. Skena dhe mbërritjet kontrollohen nga tranzicionet eksplicite.

## Pacienti, transporti dhe dorëzimi

- Mbërritja në skenë lejon regjistrimin e episodit paraspitalor. ID e dhënë kërkon qasje Care. `patientId: null` kërkon shprehimisht identitetin e përkohshëm të kontratës native. Caktimi i pacientit, marrja dhe nisja e transportit janë veprime të veçanta të versionuara.
- Evidenca paraspitalore ekspozon kategorinë, kohën, autorin dhe lidhjen e korrigjimit. Korrigjimi ose tërheqja shton rekord për të njëjtin autor, episod dhe kategori. Rreshtat e vjetër mbeten historikë. Serveri përcakton kategorinë nga rruga dhe leja përkatëse.
- Përmbledhja e transportit nxjerr kujdestarinë nga episodi, faza dhe transferimi i kryer. Kur ka caktim aktiv dhe leje vendndodhjeje, shfaqen përzgjedhja e destinacionit dhe ETA. Historiku operacional terminal jep vetëm ngjarjet e kufizuara dhe përmbledhjen e procesit.
- Dorëzimi përgatitet pas mbërritjes në destinacionin aktual. Paraqitja e kalon misionin në `HANDOVER_PENDING`. Sqarimi nga dërguesi përdor ofertën e pranuar për destinacionin efektiv dhe të dy versionet. Pranimi dhe transferimi mbeten te mjeku i caktuar i palës pritëse përmes `hospitalflow_emergency.accept_handover`. Pas revokimit të ndarjes, API-ja ruan gjendjen lokale të dorëzimit dhe kufizon qasjen e mëparshme në revizionet pritëse.
- `hospitalflow_emergency.complete_transport` kërkon transferim të kryer dhe detyrime mbështetëse të mbyllura. Vetëm atëherë misioni mbyllet dhe caktimi lirohet. `NO_TRANSPORT` përdor kushtet native të rezultatit pa pacient dhe pa përgjegjësi aktive. Gjendja e rastit Emergency mbetet e pavarur.
- `RECOVERY_REQUIRED` kërkon inspektimin pas kufirit të ri të versionit, dëshmitë e veçanta të pastrimit e rimbushjes dhe rezultatet e detyrueshme. Rutinat e rikuperimit përdorin kyçjen ekzistuese operative dhe `record_inspection` e `confirm_readiness`. Çelësat e rikuperimit përdorin regjistrin ekzistues Workflow me emra të dedikuar për të rikthyer një rezultat të autorizuar pas kthimit në shërbim. Përfundimi i pastrimit në P10 dhe përfundimi i transportit kanë efekte të pavarura.

## Migrimi dhe inventari

Migrimi 30 `20261206120000_integrate_ambulance_transport_handover_contracts` ka SHA-256 `a1eeb740b36c4e4d289991ef69ec804ed01cd12f6e45da24bb5245f8e2dc2be4`. Në P11.01 të vendosur në PostgreSQL 18, roli runtime mori SQLSTATE 42501 për nëntë lexime direkte të të dhënave GPS, klinike, të caktimit, dorëzimit, transferimit dhe inspektimit. `position_history` dhe `care_history` kishin kufij native pa ankorë për vazhdim të faqes. Migrimi shton 12 hyrje të kufizuara dhe katër funksione private për projeksionet dhe portat e kontrolluara, pa skema apo tabela të reja. [Prova e bazës](../../backend/test/database/ambulance-transport-baseline.db-spec.ts) · [Migrimi 30](../../backend/prisma/migrations/20261206120000_integrate_ambulance_transport_handover_contracts/migration.sql)

| Inventari | P11.01 | P11.02 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 187 / 162 | 218 / 190 |
| Migrime | 29 | 30 |
| Skema / tabela me RLS / politika | 17 / 247 / 263 | 17 / 247 / 263 |
| Çelësa të huaj / kufizime të tjera / indekse | 634 / 3 159 / 849 | 634 / 3 159 / 849 |
| Role / leje / hartëzime | 23 / 340 / 778 | 23 / 340 / 778 |
| Rutina runtime / sync / worker | 469 / 5 / 9 | 481 / 5 / 9 |
| Lidhje transaksionale | 127 | 158 |

Rutinat e ekspozuara përdorin `SECURITY DEFINER` me `search_path=pg_catalog, pg_temp` dhe `EXECUTE` të kufizuar. Kontrolli i katalogut ruan grantet e mëparshme, RLS-në dhe izolimin e PUBLIC, roleve anon dhe authenticated, identity sync dhe notification worker. [Manifesti SQL](database-operation-manifest.json)

## Matrica AMB-TRANS-01–20

Provat A–G janë rastet e integrimit me NestJS, PostgreSQL 18 dhe identitete sintetike HTTPS. Kodet e lejeve në matricë kanë prefiksin `ambulance.`, përveç kontratave të pritësit ku zbatohet autoriteti Emergency. [Integrimi PostgreSQL](../../backend/test/database/ambulance-transport.db-spec.ts) · [HTTP E2E](../../backend/test/ambulance-transport.e2e-spec.ts) · [Unit](../../backend/src/modules/ambulance-transport/transport-contracts.spec.ts)

| Kriteri | HTTP dhe implementimi | SQL | Leja dhe autorizimi kontekstual | Prova pozitive | Prova negative | Garancia | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AMB-TRANS-01 — Production Ambulance transport and location APIs. | Moduli i transportit dhe 31 operacionet e inventarit | Adapterët e listuar, përfshirë transaksionin e besuar | Sipas operacionit, për spitalin dhe burimin përkatës | Regjistrimi i 31 rrugëve dhe ushtrimi me HTTP | E2E mohon pa autentikim dhe pa leje | Principal runtime dhe metadata OpenAPI | PASS | Kufizohet te backend-i Ambulance. |
| AMB-TRANS-02 — Authorized GPS observation ingestion. | POST /missions/{missionId}/location | publish_position | location.publish dhe ekuipazh i misionit në fazën aktive | A ruan mostrën me autor nga konteksti | A dhe F refuzojnë ekipin tjetër dhe rolin e revokuar | Idempotencë native dhe kufizime SQL për dublikatat | PASS | Burimi CREW_DEVICE është etiketë e kontratës. |
| AMB-TRANS-03 — GPS coordinate, timestamp and accuracy integrity. | POST /missions/{missionId}/location | publish_position dhe kufizimet gps_samples | location.publish dhe caktim aktual | A verifikon koordinatat, saktësinë, matjen dhe marrjen e ruajtur | A dhe unit refuzojnë koordinata e kohë jashtë kufirit dhe numra jo të fundëm | Matja normalizohet në UTC me milisekonda, marrja caktohet në server | PASS | Pa verifikim të pajisjes ose pozicionit fizik. |
| AMB-TRANS-04 — Authorized current location and trajectory retrieval. | GET /missions/{missionId}/location dhe /trajectory | read_transport_position → read_position, read_transport_trajectory | location.read dhe caktim e turn aktiv | A lexon mostrën efektive dhe faqe të njëpasnjëshme pa dublikatë | A dhe F refuzojnë kursorin e aktorit tjetër dhe misionin e spitalit tjetër | Kursor i lidhur me subjektin, anëtarësinë, spitalin, misionin dhe intervalin | PASS | Kufiri i historikut është 24 orë për kërkesë. |
| AMB-TRANS-05 — Observation freshness and effective ordering. | GET /missions/{missionId}/location, /trajectory dhe POST /prearrival | current_sample, read_position, read_transport_trajectory, submit_prearrival | location.read ose prearrival.submit sipas veprimit | A provon renditjen e matjes dhe barazimet, D pranon NEARBY me mostër të freskët në 100 m | A përjashton matjen e ardhshme nga pozicioni efektiv, D refuzon matjen e vjetër ose 101 m | Rendi përfshin measured_at, received_at dhe ID. GPS nuk ndryshon gjendjen | PASS | 100 m përshkruan saktësinë e deklaruar. |
| AMB-TRANS-06 — Authorized scene-arrival lifecycle. | GET dhe POST /missions/{missionId}/scene, POST /scene/arrive | read_transport_scene, record_scene, advance_mission(AT_SCENE) | location.read për lexim, mission.execute dhe ekuipazhi i caktuar për shkrim | B dallon raportimin, mbërritjen dhe konfirmimin e vendngjarjes | B refuzon regjistrimin e pacientit para mbërritjes. E2E refuzon fazën arbitrare | Versioni mbron kalimin eksplicit dhe evidencën e atribuuar | PASS | Navigimi fizik mbetet integrim i veçantë. |
| AMB-TRANS-07 — Patient pickup and identity-context integrity. | POST dhe GET /missions/{missionId}/patient-encounter, POST /pickup | register_encounter, read_encounter, advance_mission(PICKED_UP) | patient.register dhe kontekst Care, clinical.read për lexim, udhëheqës për marrjen | B ruan episodin e vetëm dhe identitetin TEMPORARY | B refuzon pacientin e palidhur, shoferin dhe marrjen pa destinacion | Lidhja e ruajtur kontrollohet nga misioni dhe versioni | PASS | Verifikimi dhe pajtimi i identitetit janë procese të veçanta. |
| AMB-TRANS-08 — Authorized prehospital evidence management. | GET /missions/{missionId}/prehospital-evidence dhe POST /assessments, /interventions | read_transport_evidence, record_care | clinical.read, assessment.record ose intervention.record sipas rolit dhe ekipit | C ruan të dy kategoritë dhe atribuon autorin | C dhe E2E refuzojnë shoferin, aktorin e palidhur dhe fushat jashtë kontratës | Projeksioni lidh evidencën me episodin e misionit | PASS | Mbulon metadatat e miratuara pa shënime të lira. |
| AMB-TRANS-09 — Prehospital evidence history and correction integrity. | POST /prehospital-evidence/assessments dhe /interventions me supersedesId | record_care dhe care_records.supersedes_id | Leja e kategorisë, episodi, kategoria dhe autori origjinal | C provon korrigjimin, tërheqjen, atributet dhe historinë me faqe | C refuzon ridrejtimin në mision ose kategori tjetër dhe degëzimin e korrigjimit | Shtim i versioneve, integritet i referencës dhe idempotencë native | PASS | Korrigjimet ruajnë evidencën e mëparshme. |
| AMB-TRANS-10 — Patient custody and responsibility protection. | POST /pickup, /transport/start, /complete, GET /transport | advance_mission, complete_transport, read_transport_summary | patient.register, mission.execute ose mission.complete me kontekst të vlefshëm | B provon ASSOCIATED dhe IN_AMBULANCE_CUSTODY. D provon TRANSFERRED pas veprimit pritës | B dhe G refuzojnë anulimin, mbylljen dhe rikuperimin me përgjegjësi aktive | Përgjegjësia vjen nga episodi, faza dhe regjistri i transferimit | PASS | Rrjedha mbulon një pacient për mision. |
| AMB-TRANS-11 — Authorized transport execution and destination arrival. | POST /destination, /transport/start, /destination/arrive dhe /eta, GET /transport | set_destination, advance_mission, set_eta, read_transport | destination.manage nga udhëheqësi, mission.execute ose eta.update nga ekuipazhi | B provon nisjen dhe mbërritjen. D provon ETA CURRENT dhe STALE me pasiguri | B dhe F refuzojnë nisjen pa marrje dhe mbërritjen për destinacion tjetër | Destinacioni i versionuar dhe ETA lidhen me të njëjtin mision | PASS | ETA deklarohet nga ekuipazhi. |
| AMB-TRANS-12 — Ambulance-side handover preparation and submission. | POST /handover/prepare, /submit, /clarifications, GET /handover dhe /handover/revisions | prepare_handover, submit_handover, clarify_transport_handover → clarify_handover, projeksionet e dorëzimit | handover.submit nga udhëheqësi dhe clinical.read nga ekuipazhi aktiv, grant aktual për sqarimet | D demonstron përgatitjen, dorëzimin, sqarimin dhe ruajtjen e revizionit 1 | D refuzon para mbërritjes, ID të gabuar, dorëzim të dytë dhe sqarim të vjetruar | Idempotencë dhe kontroll i versioneve, revizionet marrin autorin nga konteksti | PASS | Pranimi i palës pritëse mbetet një kontratë më vete. |
| AMB-TRANS-13 — Receiving-authority and responsibility-transfer safeguards. | GET /handover, /transport dhe POST /complete, provë me kontratën SQL pritëse | hospitalflow_emergency.accept_handover, responsibility_transfers, complete_transport | Mjeku pritës i caktuar me lejen e transferimit, Ambulance ruan lejen e mbylljes | D verifikon marrësin, episodin, pacientin e përkohshëm lokal dhe gjendjen e transferuar | D dhe E2E refuzojnë endpoint-in e pranimit dhe mbylljen para transferimit, F refuzon grantin e vjetër | Transferimi kërkon mbërritje të vëzhguar, shqyrtim efektiv dhe sqarim të zgjidhur | PASS | P13 mbulon API-në pritëse. |
| AMB-TRANS-14 — Authorized mission completion and closure integrity. | POST /missions/{missionId}/complete dhe /no-transport, GET /transport-history | hospitalflow_emergency.complete_transport, advance_mission(NO_TRANSPORT), read_transport_events | mission.complete nga udhëheqësi aktual dhe sipas historikut të lejuar për riprovë | D verifikon mbylljen pas transferimit dhe tërheqjes së mbështetjes, G mbyll pa pacient | D refuzon mbështetjen e hapur, G refuzon pa transport kur pacienti është marrë | Lirimi i caktimit bëhet me mbylljen e vlefshme. Rasti Emergency mbetet i pavarur | PASS | Rasti mbyllet nga autoriteti Emergency. |
| AMB-TRANS-15 — Post-mission recovery and mandatory inspection obligations. | GET /shifts/{shiftId}/recovery, POST /recovery/inspections | read_transport_recovery, inspect_transport_recovery → record_inspection | equipment.inspect nga ekuipazhi aktual në turn | E lexon RECOVERY_REQUIRED dhe evidencën e re, G ruan rikuperimin pa transport | E bllokon inspektimin e vjetër dhe artikullin FAILED, G refuzon rikuperimin me mision aktiv | Kufiri i inspektimit lidhet me versionin native të mjetit | PASS | Pastrimi dhe rimbushja janë deklarime të autorizuara. |
| AMB-TRANS-16 — Authoritative return-to-service determination. | POST /shifts/{shiftId}/recovery/confirm | confirm_transport_recovery → confirm_readiness dhe ready | readiness.confirm nga udhëheqësi i turnit | E konfirmon AVAILABLE dhe të njëjtin rezultat në riprovë | E refuzon kthimin pa rimbushje, pa PASS dhe nga shoferi | Kyçje operative, version mjeti dhe regjistri idempotent Workflow | PASS | Pranimi fizik i mjetit mbetet proces i veçantë. |
| AMB-TRANS-17 — Emergency, Care and Hygiene cross-domain boundary integrity. | POST /destination, /complete dhe /recovery/confirm, rrugët e P10 dhe kontratat Emergency | set_destination dhe trigger-i i ndarjes, accept_handover, complete_transport, confirm_readiness | Ekuipazhi dhe autoritetet e secilit domen | D verifikon transferimin ndërspitalor, E përfundon pastrimin P10, F ndryshon destinacionin | D dhe F provojnë kufirin e ndarjes dhe pavarësinë e mbylljes së rastit, E pastrimin e pamjaftueshëm | Operacione të deleguara në skemat përgjegjëse | PASS | P12, P13 dhe integrimet reale kërkojnë fushëveprim të veçantë. |
| AMB-TRANS-18 — Contextual authorization, privacy, revocation and hospital isolation. | Rrugët e transportit në kontekst spitali | active_transport_location, mission_crew, transport_receiving_offer dhe projeksionet e kufizuara | Leja dhe marrëdhënia aktuale në çdo faqe dhe riprovë | A, C dhe D provojnë projeksionet e autorizuara | A, B, C, D dhe F refuzojnë spitalin tjetër, ekuipazhin tjetër, revokimin, kursorin dhe shkëputjen e përgjegjësisë | RLS dhe grantet ekzistuese ruhen. Përgjigjet janë projeksione të fiksuara | PASS | Historiku operacional terminal ka projeksion të minimizuar. |
| AMB-TRANS-19 — Transactional, concurrency, idempotency, audit and outbox integrity. | POST /location, /pickup, /transport/start, /handover/submit, /complete dhe /recovery/confirm | claim/retain_result, advance_mission, complete_transport dhe audit/outbox | Lejet e operacionit dhe kontrolli i kontekstit edhe për riprovën | A, D, E dhe G verifikojnë riprovën, një mutacion dhe provat e ruajtura | A dhe G provojnë konfliktin, versionin e vjetër, konkurrencën dhe rollback-un me gabim outbox-i | Efektet biznesore, idempotenca, auditi dhe outbox-i të pandashëm sipas rutinës | PASS | Riprova automatike e commit-it të panjohur nuk aktivizohet. |
| AMB-TRANS-20 — Production API, OpenAPI, complete regression and consolidated P11 acceptance. | 31 operacionet dhe /health, /health/ready | Inventari i lidhjeve, katalogu i migrimit dhe kontrolli OpenAPI | Principal runtime, JWT sintetik dhe PostgreSQL 18 i izoluar | Regjistri i testimit të plotë, build-i dhe 40 kriteret e konsoliduara | Rrugët e palëve të ardhshme, Swagger dhe test-only përjashtohen | Krahasimi ruan 187 kontratat, 29 migrimet dhe 1 192 testet | PASS | Pranimi mbulon vetëm fushëveprimin inxhinierik lokal. |

## P12 dhe P13

- P12 përdor identitetin e rastit në `hospitalflow_emergency.cases` dhe lidhjen unike `case_missions` me `link_mission` ose `assign_mission`. `reassign_mission` i Emergency kontrollon dispatcher-in krijues, rastin, aftësinë e mjetit, revizionet e rastit e të misionit dhe rezervimin e turnit. Komandat e misionit autonom të P11.01 ruajnë kufirin ndaj rasteve të lidhura.
- Destinacioni është përzgjedhje e versionuar. `offer_incoming` kërkon rastin e lidhur, destinacionin efektiv dhe njësinë pritëse. `change_incoming` dhe `revoke_sharing` ndryshojnë grantin. Ndryshimi i destinacionit shënon si SUPERSEDED ofertën e mëparshme. Vendndodhja operative lexohet nga dispatcher-i me autorizim aktual dhe caktim aktiv. Transmetimi në kohë reale mbetet te P15.
- P13 përdor caktimin e ekipit pritës, `observe_arrival`, shqyrtimin efektiv `review_handover` dhe `accept_handover` për transferimin e pavarur. Pas transferimit, Ambulance përdor `complete_transport` dhe P12 përdor `close_case` në transaksion të veçantë kur plotësohen kushtet e rastit.
- Politika klinike dhe profesionale, pajtimi real i identitetit, pajisjet e certifikuara, navigimi dhe GPS i jashtëm, analitika dhe publikimi real kërkojnë autorizimin dhe validimin përkatës. [Kontratat Emergency](emergency-coordination-contract.md) · [Pranimi i konsoliduar dhe AM-01–AM-24](ambulance-backend-acceptance.md)

## Regjistri i validimit

Komandat u ekzekutuan në `backend/`, ndërsa kontrolli TypeScript mobil në `mobile/`. Grupet Vitest përdorën `--reporter=default --reporter=json --outputFile.json=<raporti>`. Provat e integrimit përdorën PostgreSQL 18 në loopback dhe autentikim sintetik.

| Kontrolli | Komanda | Kodi i daljes | Rezultati |
| --- | --- | ---: | --- |
| Build, Prisma Client dhe OpenAPI | `npm.cmd run openapi:generate`, me `npm run build`, `npm run prisma:generate` dhe `nest build` të thirrura nga skriptet | 0 | Prisma Client 7.10.1 dhe OpenAPI 3.1.2. |
| Prisma validate | `npm.cmd run prisma:validate` | 0 | Skema e repo-s është e vlefshme. |
| Backend lint dhe TypeScript | `npm.cmd run lint` dhe `.\node_modules\.bin\tsc.cmd --noEmit --project tsconfig.json` | 0, 0 | Pa gabime. |
| Mobile TypeScript | `.\node_modules\.bin\tsc.cmd --noEmit` | 0 | Skedarët mobilë të krahasuar bajt për bajt. |
| Unit i plotë | `.\node_modules\.bin\vitest.cmd run` | 0 | 272 kaluan, përfshirë 266 të P11.01. |
| HTTP E2E i plotë | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --maxWorkers=2` | 0 | 243 kaluan, përfshirë 238 të P11.01. |
| Prova e bazës | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts test/database/ambulance-transport-baseline.db-spec.ts` | 0 | 2 raste, saktësisht 29 migrime para provës së grantit runtime. |
| PostgreSQL i plotë | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts` | 0 | 702 kaluan në 31 skedarë testues, përfshirë 688 të P11.01. |
| Migrimet dhe diff-i | `prisma migrate deploy`, `prisma migrate deploy --config <staged-config>` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda fixture-it | 0 | Vendosja nga zero, përditësimi mbi P11.01 të populluar, përsëritja pa migrime në pritje dhe diff-i pa dallime kaluan. |
| OpenAPI, katalogu IAM dhe lidhjet | `node scripts/openapi.mjs validate`, `node scripts/openapi.mjs check`, `node scripts/generate-permission-catalog.mjs --check`, `node scripts/inspect-transaction-bindings.mjs` | 0, 0, 0, 0 | 187 kontrata të mëparshme identike dhe 158 lidhje të verifikuara. |
| Artefakti i prodhimit | `npm.cmd run prepare:runtime -- <artifact-verified>` dhe `npm.cmd --prefix <artifact-verified> ci --omit=dev --offline --no-fund` | 0, 0 | 132 paketa runtime. Të 1 173 skedarët e kompiluar u krahasuan me artefaktin sipas SHA-256. |
| HTTP në artefakt | `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts test/database/ambulance-transport.db-spec.ts` me `HOSPITALFLOW_P1102_RUNTIME_ARTIFACT` të vendosur | 0 | 12 raste, të 31 operacionet dhe kontrolli i përgjigjeve ndaj OpenAPI. `/health` dhe `/health/ready` kthyen 200 në nisje. Pas ndërprerjes së PostgreSQL, liveness ktheu 200 dhe readiness 503. Swagger, dokumentacioni publik dhe rruga testuese kthyen 404. |
| Audit i varësive | `npm.cmd audit --json --fetch-retries=1` dhe `npm.cmd audit --omit=dev --json --fetch-retries=1` | 0, 0 | Zero gjetje te regjistri zyrtar npm. |
| Git dhe bajtet historike | `git diff --check`, `git status --short --branch`, `git check-attr text -- <migrim>` dhe SHA-256 | 0 | Dega `feature/hospitalflow-one-architecture`, HEAD `974448236df38211f291b32618c1d18f4d2878e2`, staging bosh. 25 migrimet e P07 përputhen me objektet Git dhe katër të tjerat me bazën lokale P11.01. |

| Grupi | P11.01 | P11.02 kaluan | Dështuan | U kapërcyen |
| --- | ---: | ---: | ---: | ---: |
| Unit | 266 | 272 | 0 | 0 |
| HTTP E2E | 238 | 243 | 0 | 0 |
| PostgreSQL | 688 | 702 | 0 | 0 |
| **Gjithsej** | **1 192** | **1 217** | **0** | **0** |

Krahasimi sipas skedarit, emrit dhe përsëritjes së emrit ruajti të gjitha 1 192 provat e P11.01. Të 12 rastet e artefaktit u ekzekutuan edhe nga paketa e kompiluar. Inventari i numëron vetëm një herë. PostgreSQL verifikoi edhe katalogun me 3 159 kufizime dhe 849 indekse, si dhe kopjen dhe rikthimin në klaster të veçantë të izoluar. [Katalogu dhe rikthimi](../../backend/test/database/database-integration.db-spec.ts)

Kërkesat fillestare të auditit kthyen kodin 1 për shkak të qasjes së kufizuar nga sandbox-i. Pasi komandat morën qasje të autorizuar te regjistri, të dy auditimet kthyen zero gjetje. Prova negative G injektoi një dështim të kontrolluar në outbox dhe konfirmoi rollback-un e statusit, auditit dhe çelësit idempotent. Prova u pasua nga ekzekutimi i suksesshëm. Paralajmërimet e Git për LF/CRLF i përkasin skedarëve tekst të workspace-it. Atributet dhe hash-et e migrimeve historike u kontrolluan veçmas.

## Skedarët e P11.02

Krahasimi me snapshot-in P11.01 tregon 14 skedarë të krijuar dhe 43 të përditësuar. Testet e mëparshme përfshijnë inventarin shtesë. Rastet e P11.01 për autorizimin dhe rrugët e papërshtatshme vazhdojnë të kërkojnë refuzim të qasjes.

### Krijuar

- [backend/prisma/migrations/20261206120000_integrate_ambulance_transport_handover_contracts/migration.sql](../../backend/prisma/migrations/20261206120000_integrate_ambulance_transport_handover_contracts/migration.sql)
- [backend/src/modules/ambulance-transport/ambulance-transport.module.ts](../../backend/src/modules/ambulance-transport/ambulance-transport.module.ts)
- [backend/src/modules/ambulance-transport/transport-commands.controller.ts](../../backend/src/modules/ambulance-transport/transport-commands.controller.ts)
- [backend/src/modules/ambulance-transport/transport-commands.service.ts](../../backend/src/modules/ambulance-transport/transport-commands.service.ts)
- [backend/src/modules/ambulance-transport/transport-contracts.spec.ts](../../backend/src/modules/ambulance-transport/transport-contracts.spec.ts)
- [backend/src/modules/ambulance-transport/transport-contracts.ts](../../backend/src/modules/ambulance-transport/transport-contracts.ts)
- [backend/src/modules/ambulance-transport/transport-reads.controller.ts](../../backend/src/modules/ambulance-transport/transport-reads.controller.ts)
- [backend/src/modules/ambulance-transport/transport-reads.service.ts](../../backend/src/modules/ambulance-transport/transport-reads.service.ts)
- [backend/test/ambulance-transport.e2e-spec.ts](../../backend/test/ambulance-transport.e2e-spec.ts)
- [backend/test/database/ambulance-transport-baseline.db-spec.ts](../../backend/test/database/ambulance-transport-baseline.db-spec.ts)
- [backend/test/database/ambulance-transport.db-spec.ts](../../backend/test/database/ambulance-transport.db-spec.ts)
- [backend/test/support/ambulance-transport-operations.ts](../../backend/test/support/ambulance-transport-operations.ts)
- [docs/architecture/ambulance-backend-acceptance.md](../../docs/architecture/ambulance-backend-acceptance.md)
- [docs/architecture/ambulance-transport-handover-api.md](../../docs/architecture/ambulance-transport-handover-api.md)

### Përditësuar

- [AGENTS.md](../../AGENTS.md)
- [backend/prisma/migrations/README.md](../../backend/prisma/migrations/README.md)
- [backend/scripts/inspect-transaction-bindings.mjs](../../backend/scripts/inspect-transaction-bindings.mjs)
- [backend/src/app.module.ts](../../backend/src/app.module.ts)
- [backend/src/modules/ambulance-management/ambulance-contracts.ts](../../backend/src/modules/ambulance-management/ambulance-contracts.ts)
- [backend/test/ambulance-management.e2e-spec.ts](../../backend/test/ambulance-management.e2e-spec.ts)
- [backend/test/appointment-management.e2e-spec.ts](../../backend/test/appointment-management.e2e-spec.ts)
- [backend/test/cleaning-management.e2e-spec.ts](../../backend/test/cleaning-management.e2e-spec.ts)
- [backend/test/database/ambulance-management.db-spec.ts](../../backend/test/database/ambulance-management.db-spec.ts)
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
