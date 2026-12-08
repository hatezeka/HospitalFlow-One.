# Pranimi i konsoliduar i backend-it Ambulance — P11

Ky raport lidh 40 kriteret inxhinierike të dy paketave me provat dhe me kërkesat origjinale AM-01–AM-24. Statusi i konsoliduar i P11 është **PASS** për 40 nga 40 kriteret në fushëveprimin e autorizuar lokal. Regresioni verifikoi 1 217 raste. Kriteret e P11.01 vijnë nga pranimi i verifikuar në paketën përkatëse. [P11.01, kontratat dhe provat](ambulance-fleet-crew-mission-api.md) · [P11.02, kontratat dhe provat](ambulance-transport-handover-api.md)

## Dyzet kriteret inxhinierike

| Kriteri i furnizuar | Statusi | Prova dhe shtrirja |
| --- | --- | --- |
| AMB-FLEET-01 — Production Ambulance Management module. | PASS | 35 operacionet e P11.01, roli runtime dhe kontratat OpenAPI. |
| AMB-FLEET-02 — Authorized ambulance registration and fleet management. | PASS | A regjistron tipin e flotës dhe mjetin. E mbron spitalin. |
| AMB-FLEET-03 — Vehicle lifecycle and operational restrictions. | PASS | A provon mirëmbajtjen e pensionimin. B provon kufizimin dhe inspektimin. |
| AMB-FLEET-04 — Authorized fleet retrieval and history. | PASS | A lexon flotën e historikun. E mbron burimin dhe kursorin. |
| AMB-FLEET-05 — Authorized driver and paramedic context. | PASS | A verifikon profilin, detyrën dhe turnin e shoferit e paramedikut. |
| AMB-FLEET-06 — Crew composition and personnel eligibility. | PASS | A kontrollon shoferin, klinicistin, udhëheqësin dhe stafin joaktiv. |
| AMB-FLEET-07 — Crew assignment and responsibility integrity. | PASS | A provoi unicitetin e personelit dhe ruajti historikun e caktimit. |
| AMB-FLEET-08 — Authorized shift management. | PASS | A hap turnin dhe verifikon timestamp-in UTC dhe zonën e spitalit. |
| AMB-FLEET-09 — Shift activation, closure and conflict protection. | PASS | A mbyll turnin. C dhe D bllokojnë konfliktin ose detyrimin aktiv. |
| AMB-FLEET-10 — Authorized readiness checklist and inspection. | PASS | B provon faqëzimin, inspektimin dhe gjendjen MISSING. |
| AMB-FLEET-11 — Mandatory cleaning and restocking evidence. | PASS | B i provon detyrimet veçmas dhe G provon pavarësinë e P10. |
| AMB-FLEET-12 — Authoritative ambulance readiness determination. | PASS | B provon konfirmimin e gatishmërisë native. G ruan rikuperimin. |
| AMB-FLEET-13 — Authorized mission creation and retrieval. | PASS | C provon krijimin dhe leximin e misionit, E autorizimin. |
| AMB-FLEET-14 — Vehicle and crew mission reservation. | PASS | D provon rezervimin ekskluziv dhe F ruajtjen e rezervimit pas dështimit. |
| AMB-FLEET-15 — Authorized mission assignment and acceptance. | PASS | C provon rolin e dispatcher-it dhe pranimin nga ekuipazhi. |
| AMB-FLEET-16 — Supported initial mission lifecycle integrity. | PASS | C dhe F verifikojnë nisjen, refuzimin, anulimin dhe historikun. |
| AMB-FLEET-17 — Concurrent allocation and version-conflict protection. | PASS | D dhe F verifikojnë konkurrencën dhe versionet e vjetra. |
| AMB-FLEET-18 — Contextual authorization, privacy and hospital isolation. | PASS | E provon izolimin, revokimin dhe projeksionin e kufizuar. |
| AMB-FLEET-19 — Transactional, idempotency, audit and cross-domain integrity. | PASS | F provon audit/outbox dhe riprovën. G provon kufirin Emergency dhe Hygiene. |
| AMB-FLEET-20 — Production API, OpenAPI, complete regression and P11.02 handoff. | PASS | Artefakti i P11.01 dhe regresioni i plotë i raportuar, përputhshmëria e kontratave me P11.02. |
| AMB-TRANS-01 — Production Ambulance transport and location APIs. | PASS | 31 kontratat e transportit dhe lejet OpenAPI. |
| AMB-TRANS-02 — Authorized GPS observation ingestion. | PASS | A pranon mostrën e ekuipazhit dhe refuzon aktorin e palidhur. |
| AMB-TRANS-03 — GPS coordinate, timestamp and accuracy integrity. | PASS | A krahason koordinatat, kohën dhe saktësinë me rreshtin PostgreSQL. |
| AMB-TRANS-04 — Authorized current location and trajectory retrieval. | PASS | A provon pozicionin efektiv, faqet dhe kursorin e autorizuar. |
| AMB-TRANS-05 — Observation freshness and effective ordering. | PASS | A provon renditjen dhe vjetërsinë. D verifikon pragun e NEARBY. |
| AMB-TRANS-06 — Authorized scene-arrival lifecycle. | PASS | B provon raportin, mbërritjen dhe konfirmimin në veprime të veçanta. |
| AMB-TRANS-07 — Patient pickup and identity-context integrity. | PASS | B lidh episodin e saktë, identitetin e përkohshëm dhe marrjen. |
| AMB-TRANS-08 — Authorized prehospital evidence management. | PASS | C provon kategoritë e evidencës dhe lejet e veçanta. |
| AMB-TRANS-09 — Prehospital evidence history and correction integrity. | PASS | C ruan korrigjimin, tërheqjen dhe historikun e atribuuar. |
| AMB-TRANS-10 — Patient custody and responsibility protection. | PASS | B dhe D ruajnë kujdestarinë deri te transferimi i kryer. |
| AMB-TRANS-11 — Authorized transport execution and destination arrival. | PASS | B dhe D verifikojnë destinacionin, nisjen, ETA dhe mbërritjen. |
| AMB-TRANS-12 — Ambulance-side handover preparation and submission. | PASS | D provon përgatitjen, dorëzimin dhe sqarimin me revizione. |
| AMB-TRANS-13 — Receiving-authority and responsibility-transfer safeguards. | PASS | D përdor marrësin e pavarur. F verifikon revokimin e ndarjes. |
| AMB-TRANS-14 — Authorized mission completion and closure integrity. | PASS | D përfundon misionin vetëm kur plotësohen kushtet. G provon NO_TRANSPORT. |
| AMB-TRANS-15 — Post-mission recovery and mandatory inspection obligations. | PASS | E provon RECOVERY_REQUIRED, pastrimin, rimbushjen dhe inspektimin. |
| AMB-TRANS-16 — Authoritative return-to-service determination. | PASS | E kthen mjetin në shërbim me konfirmim të autorizuar dhe riprovë. |
| AMB-TRANS-17 — Emergency, Care and Hygiene cross-domain boundary integrity. | PASS | D, E dhe F provojnë kufijtë Emergency, Care dhe P10 Hygiene. |
| AMB-TRANS-18 — Contextual authorization, privacy, revocation and hospital isolation. | PASS | A, C dhe F provojnë spitalin, ekipin, revokimin dhe kursoret. |
| AMB-TRANS-19 — Transactional, concurrency, idempotency, audit and outbox integrity. | PASS | A, D, E dhe G provojnë konkurrencë, riprovë dhe rollback. |
| AMB-TRANS-20 — Production API, OpenAPI, complete regression and consolidated P11 acceptance. | PASS | Build-i, artefakti, regresioni, OpenAPI dhe dorëzimi P12. |

## Gjurmueshmëria AM-01–AM-24

Formulimet vijnë nga katalogu i P02.08 dhe ruhen më poshtë. Termi «Kontrata» përshkruan mbulimin në backend-in e verifikuar lokalisht. Kërkesat e produktit që varen nga ndërfaqet, qeverisja ose integrimet identifikohen më vete. Shkronjat A–G lidhen me testet e paketës përkatëse. [Baza Ambulance P02.08](ambulance-management.md)

| Kërkesa origjinale | Mbulimi | Operacionet, provat dhe varësitë |
| --- | --- | --- |
| AM-01 — Ambulance Crew Authentication and Identification. | Kontrata | P11.01 `GET /personnel/me`, identiteti i verifikuar dhe konteksti i spitalit. A/E. |
| AM-02 — Activate Ambulance Shift. | Kontrata | P11.01 `POST /shifts` dhe `activate_shift`. A/D. |
| AM-03 — View Ambulance Dashboard. | Projeksionet | P11.01 flota, turni dhe misionet me P11.02 përmbledhjen e transportit. Pamja e klientit mbetet veçmas. |
| AM-04 — Verify Ambulance Equipment. | Kontrata | P11.01 checklistë, inspektim dhe prova B. P11.02 E për rikuperimin. |
| AM-05 — Manage Ambulance Availability. | Kontrata | P11.01 kufizime dhe gatishmëri fillestare. P11.02 konfirmim për rikuperimin. |
| AM-06 — Receive Emergency Mission. | Kontrata dhe varësia | P11.01 misioni autonom, caktimi dhe leximet. P12 për intake dhe koordinimin e rastit. |
| AM-07 — Accept Emergency Mission. | Kontrata | P11.01 `POST /missions/{missionId}/accept` dhe `advance_mission(ACCEPTED)`. |
| AM-08 — Reject or Report Inability to Accept Mission. | Kontrata | P11.01 refuzimi me arsye dhe lirimi i rezervimit. Rikomandimi Emergency i përket P12. |
| AM-09 — Start Emergency Mission. | Kontrata | P11.01 nisja `EN_ROUTE_TO_SCENE`. P11.02 B verifikon fazat pas nisjes. |
| AM-10 — Navigate to Emergency Location. | E pjesshme | P11.02 `GET dhe POST /scene` shërbejnë evidencën. Navigimi me hartë mbetet integrim i veçantë. |
| AM-11 — Share Ambulance GPS Location and ETA. | Kontrata | P11.02 `/location`, `/trajectory` dhe `/eta`. A/D. Integrimi me GPS real është i shtyrë. |
| AM-12 — Confirm Arrival at Emergency Scene. | Kontrata | P11.02 `POST /scene/arrive` dhe `advance_mission(AT_SCENE)`. B. |
| AM-13 — Register Patient Encounter. | Kontrata | P11.02 `/patient-encounter` dhe `register_encounter`. B verifikon Care dhe TEMPORARY. |
| AM-14 — Record Prehospital Patient Assessment. | Kontrata e metadatave | P11.02 `/prehospital-evidence/assessments`, autorësia dhe korrigjimi. C. |
| AM-15 — Record Authorized Prehospital Interventions. | Kontrata e metadatave | P11.02 `/prehospital-evidence/interventions` dhe leja përkatëse. C. |
| AM-16 — Request Additional Emergency Support. | Kontrata dhe varësia | P11.02 `/support` dhe tërheqja nga ekuipazhi. P12 për alokim dhe përgjigje. |
| AM-17 — Confirm Receiving Hospital. | Kontrata dhe varësia | P11.02 `/destination` dhe verifikimi i mbërritjes te përzgjedhja efektive. P12/P13 për koordinim dhe pranim pritës. |
| AM-18 — Confirm Patient Pickup and Start Transport. | Kontrata | P11.02 `/pickup` dhe `/transport/start`. B/G. |
| AM-19 — Monitor Patient Transport. | Projeksionet | P11.02 `/location`, `/trajectory`, `/transport` dhe `/transport-history`. Realtime i takon P15. |
| AM-20 — Send I'm Nearby Notification. | Kontrata dhe varësia | P11.02 `/prearrival` me NEARBY dhe outbox. Dorëzimi i njoftimit kërkon integrimin përkatës. |
| AM-21 — Confirm Arrival at Hospital. | Kontrata | P11.02 `POST /destination/arrive` për përzgjedhjen aktuale. B/F. |
| AM-22 — Perform Patient Handover. | Kontrata dhe varësia | P11.02 përgatitja, paraqitja dhe sqarimi i dërguesit. P13 për ndërfaqen pritëse. D provon `accept_handover` native. |
| AM-23 — Complete Mission and Restore Ambulance Readiness. | Kontrata | P11.02 `/complete`, `/no-transport`, inspektimi dhe konfirmimi i rikuperimit. D/E/G. |
| AM-24 — Review Ambulance Mission History and Analytics. | E pjesshme | P11.01 historiku i fazave fillestare, P11.02 historiku transportues. Analitika e agreguar kërkon fushëveprim përkatës. |

## Kufijtë e pranimit

P11 verifikon operacionet e Ambulance me PostgreSQL 18 të izoluar dhe identitete sintetike. P12 mbetet përgjegjës për API-në e Emergency Dispatch. P13 mbetet përgjegjës për API-në e ekipit pritës dhe transferimin nga ana pritëse. Kontratat native të Emergency u ushtruan në fixture të autorizuara për të provuar kufirin ndërmjet palëve. Integrimi me pajisje reale, hartat, validimi klinik dhe proceset e certifikimit kanë fushëveprim të veçantë.
