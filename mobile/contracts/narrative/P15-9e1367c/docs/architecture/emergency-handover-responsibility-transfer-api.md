# P13.02 — Rishikimi dhe pranimi i dorëzimit, transferimi i përgjegjësisë

## Katalogu i pranimit P13.02

Kriteret inxhinierike P13.02 përdorin katalogun ETC-HAND. Kërkesat burimore ETC-01–ETC-15 ruhen në gjurmueshmërinë e P13.

- ETC-HAND-01 — Production receiving handover and responsibility-transfer APIs.
- ETC-HAND-02 — Authorized receiving handover inbox and retrieval.
- ETC-HAND-03 — Handover evidence and current destination integrity.
- ETC-HAND-04 — Authorized receiving review creation.
- ETC-HAND-05 — Versioned receiving review evidence.
- ETC-HAND-06 — Structured clarification lifecycle.
- ETC-HAND-07 — Effective-review version protection.
- ETC-HAND-08 — Mandatory clarification and acceptance prerequisites.
- ETC-HAND-09 — Independent receiving clinical authority.
- ETC-HAND-10 — Authorized receiving acceptance.
- ETC-HAND-11 — Same-hospital patient identity integrity.
- ETC-HAND-12 — Cross-hospital patient identity and information-sharing integrity.
- ETC-HAND-13 — Atomic patient custody and responsibility transfer.
- ETC-HAND-14 — Receiving Care encounter integration.
- ETC-HAND-15 — Concurrent acceptance and duplicate-effect protection.
- ETC-HAND-16 — Authorized handover and transfer history.
- ETC-HAND-17 — Ambulance completion and Emergency closure independence.
- ETC-HAND-18 — Contextual authorization, privacy, revocation and hospital isolation.
- ETC-HAND-19 — Transactional, idempotency, audit, rollback and cross-domain integrity.
- ETC-HAND-20 — Production API, OpenAPI, complete regression and consolidated P13 acceptance.


## API-ja e prodhimit

Të shtatë operacionet e reja përdorin prefiksin `/api/v1/hospitals/emergency-team`, bearer-in ekzistues dhe `X-Hospital-Id`. `EmergencyHandoverController` përdor shërbimet ekzistuese `EmergencyTeamReadsService` dhe `EmergencyTeamCommandsService`. `ContextualOperationService` rindërton profilin, anëtarësinë dhe lejet në transaksionin e operacionit. SQL i parametrizuar ekzekutohet si `hospitalflow_runtime`. [OpenAPI 3.1.2](openapi.json) · [Manifesti PostgreSQL](database-operation-manifest.json)

| HTTP | Operacioni autoritativ PostgreSQL | Lejet efektive | OpenAPI operationId |
| --- | --- | --- | --- |
| `GET /handovers` | `hospitalflow_emergency.list_receiving_handovers` | `emergency.handover.review` | `listEmergencyReceivingHandovers` |
| `GET /cases/{incomingId}/handover/evidence` | `hospitalflow_emergency.read_receiving_handover` | `emergency.handover.review` | `getEmergencyReceivingHandoverEvidence` |
| `GET /cases/{incomingId}/handover/revisions` | `hospitalflow_emergency.list_receiving_handover_revisions` | `emergency.handover.review` | `listEmergencyReceivingHandoverRevisions` |
| `GET /cases/{incomingId}/handover/reviews` | `hospitalflow_emergency.list_receiving_handover_reviews` | `emergency.handover.review` | `listEmergencyReceivingHandoverReviews` |
| `GET /cases/{incomingId}/handover/transfer` | `hospitalflow_emergency.receiving_transfer` | `emergency.handover.accept` | `getEmergencyReceivingTransfer` |
| `POST /cases/{incomingId}/handover/reviews` | `hospitalflow_emergency.review_handover` | `emergency.handover.review` | `reviewEmergencyReceivingHandover` |
| `POST /cases/{incomingId}/handover/acceptance` | `hospitalflow_emergency.accept_handover` | `emergency.handover.accept` dhe `emergency.responsibility.transfer` | `acceptEmergencyReceivingHandover` |

### Radha, evidenca dhe historiku

Radha përmban dorëzime të dërguara me mision në `HANDOVER_PENDING`, grant `ACKNOWLEDGED` për destinacionin aktual dhe anëtar të caktuar, të konfirmuar e me autoritet rishikimi në departamentin pritës. Ajo kthen identifikuesit operacionalë, kohën e dorëzimit, dy versionet dhe treguesin e sqarimit. `GET …/handover/evidence` përdor `prehospital_projection` për deri në 40 evidenca efektive me llojin dhe kohën. Kthen edhe rishikimin më të fundit të revizionit efektiv, gatishmërinë aktuale dhe vëzhgimin e fundit të mbërritjes. Korrigjimet paraspitalore të P11.02 hyjnë në projeksion sipas saktësimeve efektive. Shkrimet e evidencës përdorin fazat ekzistuese të P11.02 deri në `AT_HOSPITAL`.

`GET …/handover/revisions` dhe `GET …/handover/reviews` kthejnë historikun e ruajtur. Versioni 1 shfaqet në përmbledhje sapo dorëzohet evidenca dhe materializohet në histori gjatë rishikimit të parë. Pas transferimit, mjeku që pranoi mund të lexojë historikun e vet me lejen dhe departamentin aktual. Marrja e evidencës aktive mbyllet me transferimin. `GET …/handover/transfer` përdor kontratën native vetëm për mjekun pranues dhe kthen ID-të lokale të pacientit dhe episodit, transferimin dhe kohën.

Kursoret e nënshkruar lidhen me subjektin, anëtarësinë, spitalin, koleksionin, rendin dhe rastin kur ka filtër. PostgreSQL zbaton kufirin dhe rendin sipas kohës dhe UUID-së. Faqja pasuese verifikon sërish lejet dhe kontekstin. Identiteti i pacientit dërgues, lidhja e llogarisë dhe përmbajtja klinike pa lidhje me rastin mbeten jashtë projeksioneve pritëse.

### Rishikimi dhe sqarimi i versionuar

Komandat kërkojnë `Idempotency-Key`, `version` të hyrjes pritëse dhe `handoverVersion` të evidencës. Rishikimi lejon `REVIEWED` me arsye bosh, ose `CLARIFICATION_REQUIRED` dhe `DEFERRED` me arsye të strukturuar. Vlerat e PostgreSQL janë `INFORMATION_INCOMPLETE`, `EVIDENCE_INCONSISTENT` dhe `RECIPIENT_UNAVAILABLE`. Autori del nga stafi i caktuar dhe i konfirmuar.

Ekuipazhi përdor `POST /api/v1/hospitals/ambulances/missions/{missionId}/handover/clarifications` me `handoverVersion`, `incomingVersion` dhe `answer`. `hospitalflow_ambulance.clarify_transport_handover` delegon te `hospitalflow_emergency.clarify_handover` me `ambulance.handover.submit`, udhëheqësin aktual të misionit dhe grantin e destinacionit. `EVIDENCE_REVIEWED` ose `UNABLE_TO_CLARIFY` shton një revizion të atribuuar. Rishikimi i vlefshëm i pranimit i përket revizionit të ri. Versionet e mëparshme ruhen. [Dërgimi dhe sqarimi P11.02](ambulance-transport-handover-api.md)

### Pranimi dhe identiteti

`accept_handover` kërkon të dyja lejet e pranimit, rolin `EMERGENCY_DOCTOR`, caktim të konfirmuar dhe të vlefshëm, grantin efektiv, një dorëzim `HANDOVER_PENDING`, versionet aktuale dhe rishikimin më të fundit `REVIEWED` nga i njëjti mjek. Kushtet native kërkojnë `OBSERVED` dhe sqarim të përfunduar me evidencë të vlefshme. Gatishmëria mbetet attestimi operacional i P13.01. Rrjedha A e siguron para mbërritjes dhe rishikimit. Rrjedha B provon se gatishmëria e konfirmuar lë ende në fuqi kushtin e vëzhgimit.

Brenda spitalit, SQL ripërdor identitetin e burimit nëse është aktiv. Mes spitaleve krijon identitet lokal `TEMPORARY`. Regjistrimi i episodit Emergency fillon `REGISTERED`. Kujdestaria kalon vetëm me regjistrimin përfundimtar të transferimit. Identiteti, episodi, transferimi, gjendja e hyrjes dhe ngjarjet audit/outbox regjistrohen në të njëjtin transaksion me idempotencën. Evidenca pas transferimit është fatura lokale e mjekut pranues. Verifikimi demografik dhe vendosja në dhomë ose shtrat kanë lifecycle të veçantë në Care.

### Pas transferimit

| Kontrata e ripërdorur | SQL | Autoriteti dhe kushti |
| --- | --- | --- |
| P11.02 `POST /api/v1/hospitals/ambulances/missions/{missionId}/complete` | `hospitalflow_emergency.complete_transport` | `ambulance.mission.complete`, udhëheqësi aktual, transferim i kryer dhe mbështetje e zgjidhur. |
| P12 `POST /api/v1/hospitals/emergency-dispatch/cases/{caseId}/close` | `hospitalflow_emergency.close_case` | `emergency.case.close`, dispeçeri i rastit, misione të mbyllura dhe detyrime mbështetëse të zgjidhura. |
| P11.02 `POST /api/v1/hospitals/ambulances/shifts/{shiftId}/recovery/inspections` dhe `…/recovery/confirm` | `hospitalflow_ambulance.inspect_transport_recovery` dhe `hospitalflow_ambulance.confirm_transport_recovery` | `ambulance.equipment.inspect` dhe `ambulance.readiness.confirm`, ekuipazhi i turnit, inspektimi dhe konfirmimi sipas kontratës së flotës. |

Misioni mbetet i hapur pas transferimit derisa ekuipazhi ta përfundojë. Rasti i emergjencës mbyllet veçmas nga dispeçeria. Pas përfundimit, automjeti kalon në `RECOVERY_REQUIRED` dhe mbetet nën kontrollin e gatishmërisë së flotës. Regjistrimi i pritjes, mbyllja e rastit dhe rikthimi i automjetit kanë autorë e versione të pavarura. [Kontrata Emergency Coordination](emergency-coordination.md) · [Dispeçeria P12](emergency-dispatch-api.md)

### Migrimi dhe kufiri i sigurisë

Provat në migrimin 32 verifikuan `42501` për tabelat e hyrjes, evidencës, revizioneve dhe rishikimeve. `prehospital_projection` mbante katër fusha të autorizuara të detajit lokal dhe kontratat native `review_handover`, `accept_handover` dhe `receiving_transfer` ishin të ekzekutueshme. Migrimi 33 shton katër lexime me `EXECUTE` të kufizuar dhe tri ndihmëse private. Hyrjet kanë `SECURITY DEFINER` me `search_path = pg_catalog, pg_temp`. API-ja e pranimit thërret një herë rutinën e transferimit dhe përdor strategjinë ekzistuese të komandës pa retry automatik. [Provat e bazës](../../backend/test/database/emergency-handover-baseline.db-spec.ts) · [Migrimi SQL](../../backend/prisma/migrations/20261206150000_integrate_emergency_handover_responsibility_transfer_contracts/migration.sql)


## Matrica e pranimit P13.02

Formulimet e sakta gjenden në katalogun në krye. A–H i referohen testeve HTTP me PostgreSQL 18 dhe autentikim HTTPS sintetik. [Skenarët e integrimit](../../backend/test/database/emergency-handover.db-spec.ts) · [Kontratat HTTP](../../backend/test/emergency-handover.e2e-spec.ts) · [DTO-të](../../backend/src/modules/emergency-team/handover-contracts.spec.ts)

| Kriteri | Kontrata dhe implementimi | Lejet | Konteksti | Prova pozitive | Prova negative dhe garancia | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ETC-HAND-01 | `EmergencyHandoverController` dhe 7 kontratat në tabelën HTTP–SQL. | Lejet e operacionit përkatës. | Bearer, spital dhe anëtarësi aktive, autorizim në transaksion. | HTTP inventarizon shtatë operacionet dhe provat e runtime-it i ekzekutojnë nga artefakti. | 401 pa identitet dhe 403 pa një nga dy lejet e pranimit. Rrugët e testit dhe Swagger kthejnë 404. | PASS | Sipërfaqe backend. |
| ETC-HAND-02 | `GET /handovers` → `list_receiving_handovers`. `GET …/handover/evidence` → `read_receiving_handover`. | `emergency.handover.review`. | Departament pritës aktiv, grant `ACKNOWLEDGED`, staf i caktuar dhe i konfirmuar. | A kthen misionin e dorëzuar për mjekun dhe infermierin e caktuar. | A kthen radhë boshe para dërgimit dhe pas transferimit. G refuzon burimin e grantit të vjetër. | PASS | Kursori kufizon radhën e dorëzimeve aktive. |
| ETC-HAND-03 | `GET …/handover/evidence` → `read_receiving_handover` dhe `prehospital_projection`. | `emergency.handover.review`. | Rast, mision, hyrje, spital dhe destinacion efektiv. Vetëm evidenca e misionit të dorëzuar. | A kthen saktësimin efektiv dhe identifikuesit e grantit të saktë. | A refuzon korrigjimin e evidencës paraspitalore pas dërgimit. G refuzon destinacionin e vjetër. | PASS | Deri në 40 evidenca të strukturuara, pa përmbajtje klinike të lirë. |
| ETC-HAND-04 | `POST …/handover/reviews` → `review_handover`. | `emergency.handover.review`. | Anëtar i konfirmuar, grant i vlefshëm dhe versionet aktuale. | A regjistron rishikimin e mjekut dhe infermierit me autor të dallueshëm. | G refuzon replay pas zëvendësimit dhe HTTP refuzon autor të furnizuar në payload. | PASS | Rishikimi regjistron vendimin e personit të autorizuar. |
| ETC-HAND-05 | `GET …/handover/revisions` dhe `…/reviews` → `list_receiving_handover_revisions`, `list_receiving_handover_reviews`. | `emergency.handover.review`. | Revizionet dhe rishikimet lidhen nga hyrja, misioni, spitali dhe destinacioni. | B ruan tre revizionet, përgjigjet dhe rishikimet e mëparshme në histori. | B refuzon kursorin e revizioneve në koleksionin e rishikimeve dhe rishikimin me version të vjetër. | PASS | Revizioni fillestar materializohet nga rishikimi i parë. |
| ETC-HAND-06 | `POST …/handover/reviews` me `CLARIFICATION_REQUIRED` → `review_handover`. P11.02 `POST …/handover/clarifications` → `clarify_transport_handover` dhe `clarify_handover`. | `emergency.handover.review` dhe `ambulance.handover.submit`. | Staf pritës i konfirmuar dhe udhëheqës aktual i ekuipazhit për përgjigjen. | B provon `UNABLE_TO_CLARIFY` dhe `EVIDENCE_REVIEWED` në revizione të reja. | B refuzon versionin e gabuar të hyrjes. HTTP refuzon arsye jashtë DTO-së. | PASS | Përdoren arsyet dhe përgjigjet e katalogut vendas. |
| ETC-HAND-07 | `POST …/handover/reviews` dhe `…/acceptance` → `review_handover`, `accept_handover`. | `emergency.handover.review` për rishikim dhe dy lejet e transferimit për pranim. | Versioni efektiv, versioni i hyrjes dhe rishikimi i fundit i autorit. | B lejon pranim të revizionit 3 pas rishikimit të tij. | B refuzon rishikim dhe pranim të revizionit të vjetër, si dhe pranim të revizionit të ri pa rishikimin e tij. | PASS | Konsumatori rilexon versionet pas konfliktit. |
| ETC-HAND-08 | `POST …/handover/acceptance` → `accept_handover`. `POST …/arrivals` → `observe_arrival`. | `emergency.handover.accept` dhe `emergency.responsibility.transfer`. Për mbërritjen `emergency.arrival.confirm`. | `OBSERVED`, dorëzim efektiv, rishikim i përshtatshëm dhe sqarim i zgjidhur. | A dhe B kryejnë pranim me parakushtet native. | B refuzon pranim pa mbërritje, pas deferral-it, me sqarim të hapur dhe me `UNABLE_TO_CLARIFY`. | PASS | Gatishmëria operative ruan kontratën e saj në P13.01. |
| ETC-HAND-09 | `POST …/handover/acceptance` → `accept_handover` dhe `assigned_actor`. | `emergency.handover.accept` dhe `emergency.responsibility.transfer`. | `EMERGENCY_DOCTOR` aktual, anëtar i konfirmuar dhe autor i rishikimit efektiv. | A pranon pasi mjeku regjistron rishikimin e vet. | A refuzon infermierin dhe mjekun me rishikim të bërë nga një autor tjetër. G refuzon pas zëvendësimit. | PASS | Autoriteti profesional përdor rolet ekzistuese. |
| ETC-HAND-10 | `POST …/handover/acceptance` → `accept_handover`. | Të dyja lejet e pranimit dhe transferimit. | Caktimi klinik i konfirmuar, hyrja dhe dorëzimi aktual, versionet dhe mbërritja. | A kthen ID-në e transferimit dhe `GET …/transfer` e verifikon. | A refuzon pranimin para rishikimit. E refuzon versionin konkurrues. | PASS | Pranimi i dorëzimit ekzekutohet bashkë me transferimin vendas. |
| ETC-HAND-11 | `POST …/acceptance` dhe `GET …/transfer` → `accept_handover`, `receiving_transfer`. | Të dyja lejet te komanda dhe `emergency.handover.accept` te fatura. | I njëjti spital, pacient burim aktiv dhe mjek pranues i caktuar. | C ruan të njëjtën ID të verifikuar dhe regjistron episod të ri. | C vërteton numër të pandryshuar pacientësh. DTO refuzon ID të imponuar nga klienti. | PASS | Rregulli i ripërdorimit zbatohet për identitetin aktiv. |
| ETC-HAND-12 | `POST …/acceptance`, `GET …/evidence` dhe `GET …/transfer` → `accept_handover`, `read_receiving_handover`, `receiving_transfer`. | Lejet e rishikimit, pranimit dhe transferimit sipas operacionit. | Grant i destinacionit të ri, tenant pritës dhe mjeku pranues. | D krijon pacient lokal `TEMPORARY` dhe episodin e tij. | D vërteton ID të ndryshme, asnjë lidhje llogarie, asnjë verifikim automatik dhe refuzim të spitalit tjetër. | PASS | Pajtimi i identitetit i përket Care. |
| ETC-HAND-13 | `POST …/handover/acceptance` → `accept_handover`. P11 `GET …/transport` dhe P12 `GET …/missions/{missionId}` lexojnë kujdestarinë. | Të dyja lejet e pranimit. Lejet native të leximit të P11/P12. | Grant efektiv, burime ekzistuese dhe transaksioni i transferimit. | A dhe D konfirmojnë kalimin në `TRANSFERRED` vetëm pas regjistrimit të transferimit. | F injekton refuzim të commit-it dhe mban `IN_AMBULANCE_CUSTODY`. | PASS | Përfundimi i misionit mbetet komandë më vete. |
| ETC-HAND-14 | `POST …/acceptance` dhe `GET …/transfer` → `accept_handover`, `receiving_transfer`. | Lejet e pranimit dhe transferimit sipas tabelës. | Episodi i regjistruar në tenant-in pritës lidhet me pacientin që zgjodhi SQL. | C dhe D verifikojnë `REGISTERED`, llojin `EMERGENCY` dhe autorin. | C dhe D gjejnë zero vendosje Care nga pranimi. F verifikon rollback të episodit. | PASS | Aktivizimi dhe vendosja fizike përdorin Care. |
| ETC-HAND-15 | `POST …/acceptance` → `accept_handover`. | Të dyja lejet e pranimit dhe transferimit. | Bllokimet native të dërguesit dhe pritësit, versioni dhe çelësat unikë. | E merr një transferim, një episod dhe të njëjtin rezultat nga replay i autorizuar. | E refuzon kërkesën konkurruese dhe replay pas pezullimit, duke ruajtur një efekt biznesi. | PASS | Skenari ushtron dy kërkesa të pavarura të të njëjtit mjek të autorizuar. |
| ETC-HAND-16 | `GET …/revisions`, `…/reviews` dhe `…/transfer` → dy listat e historikut dhe `receiving_transfer`. | `emergency.handover.review` për histori dhe `emergency.handover.accept` për transferim. | Staf i caktuar me grant aktiv, ose mjeku pranues me autoritet aktual për arkivin e vet. | A dhe B lexojnë rishikimet dhe revizionet e ruajtura pas transferimit. D lexon faturën. | A refuzon infermierin në arkivin pas transferimit. D refuzon mjekun tjetër dhe tenant-in tjetër. | PASS | Arkivi i P13.02 përdor vetëm historikun e dorëzimit dhe faturën lokale. |
| ETC-HAND-17 | P11.02 `POST …/complete`, P12 `POST …/close`, P11.02 `…/recovery/inspections` dhe `…/recovery/confirm` → `complete_transport`, `close_case` dhe rutinat e flotës. | `ambulance.mission.complete`, `emergency.case.close`, `ambulance.equipment.inspect` dhe `ambulance.readiness.confirm`. | Udhëheqës, dispeçer dhe ekuipazh sipas detyrës me gjendjet dhe versionet përkatëse. | H mbyll misionin pas transferimit dhe zgjidhjes së mbështetjes, pastaj mbyll rastin dhe kryen rikuperimin veçmas. | H refuzon mbylljet para kushteve dhe rikuperimin para inspektimit. | PASS | Rikuperimi fizik mbetet i paverifikuar jashtë mjedisit sintetik. |
| ETC-HAND-18 | Të shtatë kontratat e `EmergencyHandoverController` dhe rutinat e grantit P13.01. | Lejet efektive për operacionin dhe detyrën aktuale. | RLS, scope spitali, departamenti, anëtarësia, caktimi dhe granti. | A–D kufizojnë përgjigjet te misioni dhe identiteti pritës i autorizuar. | G ushtron devijim, revokim, zëvendësim dhe pezullim. B refuzon kursorin e zëvendësuar. Provë DB mohon tabelat dhe ndihmësen private. | PASS | Provat përdorin vetëm të dhëna sintetike. |
| ETC-HAND-19 | `POST …/reviews` dhe `…/acceptance` → `review_handover`, `accept_handover` dhe audit/outbox Workflow. | Lejet e rishikimit, pranimit dhe transferimit. | Autorizim para replay, version i pritur, transaksion pa retry automatik. | E provon commit dhe idempotencë. F lejon riprovë me çelësin fillestar pasi verifikon rollback-un. | F refuzon commit-in dhe verifikon identitetin, episodin, kujdestarinë, rishikimin, ngjarjet, outbox-in dhe çelësin. G refuzon payload-in tjetër me të njëjtin çelës. | PASS | Gabimi i kontrolluar i commit-it maskohet me `HOSPITAL_TRANSACTION_FAILED`. |
| ETC-HAND-20 | Artefakti NestJS, OpenAPI 3.1.2, migrimi 33 dhe raporti i konsoliduar P13. | RLS, principalet e kufizuara dhe 340 lejet ekzistuese. | Artefakt prodhimi në loopback me PostgreSQL 18 dhe HTTPS sintetik. | Regresioni, inventarët, migrimet, kontratat OpenAPI, auditimi dhe prova e çdo operacioni të ri. | Kontrata HTTP, testet e mëparshme dhe checksum-et krahasohen. Provat verifikojnë mungesën e rrugëve publike të Swagger. | PASS | Verifikim i kufizuar në mjedisin inxhinierik të izoluar. |


## Inventari dhe skedarët

| Inventari | P13.01 | P13.02 |
| --- | ---: | ---: |
| Operacione HTTP | 275 | 282 |
| Shtigje OpenAPI | 239 | 245 |
| Migrime | 32 | 33 |
| Skema të domenit | 17 | 17 |
| Tabela me RLS | 247 | 247 |
| Politika RLS | 263 | 263 |
| Çelësa të huaj | 634 | 634 |
| Kufizime të tjera | 3 159 | 3 159 |
| Indekse | 849 | 849 |
| Role | 23 | 23 |
| Leje | 340 | 340 |
| Hartëzime rol–leje | 778 | 778 |
| Funksione runtime | 503 | 507 |
| Identity sync | 5 | 5 |
| Notification worker | 9 | 9 |
| Lidhje transaksionesh | 216 | 223 |

### Skedarët e krijuar

- `backend/prisma/migrations/20261206150000_integrate_emergency_handover_responsibility_transfer_contracts/migration.sql`
- `backend/src/modules/emergency-team/emergency-handover.controller.ts`
- `backend/src/modules/emergency-team/handover-contracts.spec.ts`
- `backend/src/modules/emergency-team/handover-contracts.ts`
- `backend/test/database/emergency-handover-baseline.db-spec.ts`
- `backend/test/database/emergency-handover.db-spec.ts`
- `backend/test/emergency-handover.e2e-spec.ts`
- `backend/test/support/emergency-handover-operations.ts`
- `docs/architecture/emergency-handover-responsibility-transfer-api.md`
- `docs/architecture/emergency-team-backend-acceptance.md`

### Skedarët e përditësuar

- `AGENTS.md`, `backend/prisma/migrations/README.md`, `backend/scripts/inspect-transaction-bindings.mjs`.
- Në `backend/src/modules/emergency-team/` u përditësuan `emergency-team.module.ts`, `team-commands.service.ts`, `team-reads.service.ts`.
- Në `backend/test/database/` u përditësuan `ambulance-management.db-spec.ts`, `ambulance-transport.db-spec.ts`, `ambulance.db-spec.ts`, `appointment-management.db-spec.ts`, `appointment.db-spec.ts`, `authorization.db-spec.ts`, `care.db-spec.ts`, `cleaning-management.db-spec.ts`, `communication.db-spec.ts`, `coordination.db-spec.ts`, `database-integration.db-spec.ts`, `doctor-management.db-spec.ts`, `emergency.db-spec.ts`, `hospital.db-spec.ts`, `identity-sync.db-spec.ts`, `laboratory.db-spec.ts`, `nursing.db-spec.ts`, `nutrition.db-spec.ts`, `patient-management.db-spec.ts`, `pharmacy.db-spec.ts`, `postgres-fixture.ts`, `radiology.db-spec.ts`, `workflow.db-spec.ts`, `emergency-dispatch.db-spec.ts`, `emergency-team.db-spec.ts`.
- Në `backend/test/support/` u përditësuan `compiled-api-runtime.ts`.
- Në `backend/test/` u përditësuan `ambulance-management.e2e-spec.ts`, `ambulance-transport.e2e-spec.ts`, `appointment-management.e2e-spec.ts`, `cleaning-management.e2e-spec.ts`, `doctor-management.e2e-spec.ts`, `nursing.e2e-spec.ts`, `openapi.e2e-spec.ts`, `patient-management.e2e-spec.ts`.
- Në `docs/architecture/` u përditësuan `backend-database-contracts.md`, `database-integration.md`, `database-operation-manifest.json`, `emergency-coordination-traceability.md`, `openapi.json`, `overview.md`, `emergency-team-resource-readiness-api.md`.

Shërbimet e ekipit pritës marrin metodat e reja për dorëzim. Përditësimet në provat ekzistuese pasqyrojnë vetëm inventarin e shtuar, historinë e migrimeve dhe futjen e shtegut të ri në listën OpenAPI. Të dy skedarët mobile dhe kodi prodhues P12 përputhen bajt për bajt me gjendjen fillestare.


## Validimi përfundimtar dhe gjendja lokale

**P13.02 — PASS në mjedisin inxhinierik të izoluar.** Të 20 kriteret ETC-HAND kaluan. Pranimi i konsoliduar i P13 përfshin 40 nga 40 kritere, me gjurmueshmëri të veçantë për 15 kërkesat origjinale ETC. [Matrica e konsoliduar dhe dorëzimi P14.01](emergency-team-backend-acceptance.md)

| Regresioni | P13.01 | Kaluan në P13.02 | Dështuan | U anashkaluan | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: |
| Njësi | 282 | 287 | 0 | 0 | 29 |
| HTTP E2E | 250 | 255 | 0 | 0 | 22 |
| PostgreSQL 18 | 727 | 739 | 0 | 0 | 37 |
| **Gjithsej** | **1 259** | **1 281** | **0** | **0** | **88** |

Krahasimi verifikoi skedarin, emrin dhe numrin e shfaqjeve për të 1 259 testet e mëparshme. U shtuan 22 teste, përfshirë dy prova mbi bazën e saktë P13.01. Shtatë operacionet e P13.02 u ushtruan nga artefakti i kompajluar me PostgreSQL dhe HTTPS sintetik, me validim të përgjigjeve OpenAPI. Provat e artefaktit numërohen brenda regresionit PostgreSQL. `/health` dhe `/health/ready` kthyen `200`. Swagger dhe rrugët e sondave të testeve kthyen `404`.

Të 275 operacionet e mëparshme dhe komponentët OpenAPI përputhen objekt për objekt me P13.01. Artefakti përmban 132 paketa runtime. Të 1 215 skedarët e kompajluar u krahasuan bajt për bajt me build-in. SHA-256 i inventarit të renditur është `148b0cc6519665f1c7783840812473a77f050e62f06ee88d648a725c0754a095`.

### Komandat e ekzekutuara

Komandat e backend-it u ekzekutuan në `backend/`, TypeScript mobile në `mobile/` dhe komandat e Git-it në rrënjë. `$proofRoot` përfaqëson direktorinë e përkohshme të provave, `$previousProofRoot` direktorinë e raporteve të P13.01 dhe `$artifact` nënfolderin `artifact-verified`. Për PostgreSQL `POSTGRES_BIN` tregoi te instalimi PostgreSQL 18 dhe `HOSPITALFLOW_P1302_RUNTIME_ARTIFACT` te artefakti i verifikuar.

| Kontrolli | Komanda | Kodi i daljes dhe evidenca |
| --- | --- | --- |
| Build dhe gjenerim | `npm.cmd run build` me `npm run prisma:generate` nga `prebuild` | 0. Prisma Client 7.10.1 dhe build NestJS. |
| Validimi Prisma | `npm.cmd run prisma:validate` | 0. |
| Njësi | `node node_modules/vitest/vitest.mjs run --maxWorkers 3 --reporter=dot --reporter=json --outputFile "$proofRoot/p1302-unit-final.json"` | 0. 287 kaluan. |
| HTTP E2E | `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --silent --reporter=dot --reporter=json --outputFile "$proofRoot/p1302-http-final.json"` | 0. 255 kaluan. |
| PostgreSQL | `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 3 --reporter=dot --reporter=json --outputFile "$proofRoot/p1302-postgres-final.json"` | 0. 739 kaluan dhe të shtatë operacionet u verifikuan nga artefakti. |
| Lint | `npm.cmd run lint` | 0. |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit --incremental false` në backend dhe mobile | 0 për të dy. |
| Migrimet | `prisma migrate deploy` nga fixture-at. `--config` për vendosjen e fazës P13.01 | 0. Deploy i pastër, vendosje mbi P13.01 të populluar dhe përsëritje. Të 32 checksum-et historike përputhen. |
| Prisma diff | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` në cluster të restauruar | 0. Skema përputhet. |
| Backup dhe restore | `pg_dump` dhe `pg_restore` nga prova e cluster-it të veçantë | 0 për të dy. 11 kontrolle të normalizuara. |
| OpenAPI | `node scripts/openapi.mjs generate`, `node scripts/openapi.mjs validate` dhe `node scripts/openapi.mjs check` | 0 për të tri. Artefakti 3.1.2 përputhet me rrugët, DTO-të dhe autorizimin. |
| Katalogu dhe lidhjet | `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 për të dy. 340 leje dhe 223 lidhje. |
| Artefakti | `npm.cmd run prepare:runtime -- "$artifact"` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache "$npmCache"` | 0 për të dy. 132 paketa runtime. |
| Varësitë | `npm.cmd audit --registry=https://registry.npmjs.org --json` dhe `npm.cmd audit --omit=dev --registry=https://registry.npmjs.org --json` | 0 për të dy. Zero gjetje si në bazën P13.01. |
| Krahasimi final | `node "$proofRoot/verify-p1302.mjs" "$proofRoot" "$previousProofRoot" final` dhe `node "$proofRoot/verify-report.mjs" "$proofRoot" final` | 0 për të dy. Inventari dhe provat e regresionit, dosja e migrimeve, OpenAPI, artefakti dhe matrica. |
| Git | `git diff --check` dhe `git status --short --branch --untracked-files=all` | 0 për të dy. Staging bosh. |

### Dështimet dhe korrigjimet

- U riprodhua mungesa e projeksioneve dhe mohimi `42501` i tabelave në bazën P13.01. Shtuam katër funksione leximi të kufizuara. Rutinat native të shkrimit ruajtën sjelljen e tyre.
- Në provën e parë të migrimit një delimitues i funksionit SQL dha `42601`. U korrigjua te migrimi 33. Vendosja, përsëritja dhe krahasimi i skemës kaluan në provën përfundimtare.
- Në xhirot e fokusuara prova e refuzimit të qëllimshëm gjatë commit-it priste fillimisht konfliktin e biznesit dhe më pas kodin e përgjithshëm `INTERNAL_ERROR`. Kufiri ekzistues kthen `500 HOSPITAL_TRANSACTION_FAILED`. Prova përfundimtare verifikon atë kod të saktë dhe ruajtjen e gjendjes së hyrjes, rishikimeve, revizioneve, pacientëve, episodeve, auditit, outbox-it dhe çelësit. Pas heqjes së trigger-it sintetik, i njëjti çelës prodhoi një transferim të vetëm.

### Integriteti Git dhe kufiri i dorëzimit

`git fsck --full --strict --no-dangling` fillimisht dha kodin `2` për pemën kanonike të zbrazët. `git hash-object -t tree -- <skedari-bosh>` verifikoi `4b825dc642cb6eb9a060e54bf8d69288fbee4904` me kod `0`. `git hash-object -w -t tree -- <skedari-bosh>` e riktheu përmes Git-it me kod `0`. Kontrolli i plotë pas rikthimit dha `0`. `HEAD` dhe referencat e depozitës u krahasuan me gjendjen para shkrimit.

Dega `feature/hospitalflow-one-architecture` qëndron në `bae1b57412fbb35da5850972f1ff562ad0b38879`. Puna P12 dhe P13 ruhet lokalisht. Kjo provë vlen për PostgreSQL 18 të izoluar, identitet dhe evidencë sintetike. Qeverisja klinike, shërbimet reale dhe verifikimi i burimeve fizike kanë fushëveprim të veçantë. P14.01 merr kontratat për episodin, vendosjen, lëvizjen, kujdestarinë, rezervimet dhe Hygiene/Workflow nga dokumenti i dorëzimit. [Dorëzimi P14.01](emergency-team-backend-acceptance.md#dorëzimi-për-p1401-internal-patient-transport)
