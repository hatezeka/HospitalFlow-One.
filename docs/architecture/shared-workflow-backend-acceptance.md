# Pranimi i konsoliduar i backend-it Shared Workflow P05

**P05.02.01 dhe P05 i konsoliduar — PASS në fushëveprimin lokal të autorizuar.** P05.02 përfundoi me katër kritere të pjesshme për shkak të mungesës së rutinave të leximit. Migrimi 22 shton historikun e verifikimeve, grafikun dhe eskalimet nën kontekst aktual. Regjistri P05.02 më poshtë ruan evidencën e hapit paraprak. [P05.01](workflow-api-requests-tasks-assignments.md) · [Kontratat e konsoliduara dhe dorëzimi](workflow-api-verifications-dependencies-escalations.md)

## Kërkesat funksionale të disponueshme

| Burimi i miratuar | Përmbajtja dhe mbulimi |
| --- | --- |
| M1–M3, rrjedha universitare e pastrimit | Identifikimi, shikimi i kërkesave, krijimi, ruajtja dhe rifreskimi i listës mbeten te MVP-ja historike. P05 përdor backend-in e autorizuar gradual për Workflow. |
| P02.05 Shared Workflow | Burimet përfshijnë auditin, varësitë, caktimet, konfliktet, verifikimin, eskalimet dhe idempotencën. Të njëjtat modele e rutina mbajnë gjendjen. |
| P05.01 dhe P05.02 | Kërkesat, task-et dhe caktimet funksionojnë bashkë me vendimet e verifikimit, korrigjimin, parakushtet, eskalimet dhe mbylljen. Projeksionet e bllokuara përshkruhen pranë kritereve përkatëse. |

Kërkimi i fokusuar mbuloi dokumentet rrënjë, materialet e pakos P02.05 dhe kontratat e arkitekturës. Katalogu i veçantë i identifikuesve origjinalë Workflow Use Case, User Story dhe Acceptance Criteria mbetet i pagjetur. `WF-API` dhe `WF-COMP` janë kriteret teknike të propozuara në specifikimet e pakove. Gjurmueshmëria funksionale mbetet e kufizuar te materialet e disponueshme. Katalogu dinamik i kategorive mbetet i shtyrë pas `42501` të provuar. Krijimi me dy kodet e dokumentuara vijon përmes rutinës native. [HARTA](../../HARTA.md) · [MODELI](../../MODELI.md) · [BISEDAT](../../BISEDAT.md) · [P02.05](shared-workflow.md)

## Inventari HTTP

Kërkesat, detyrat, caktimet dhe komandat e reja më poshtë përdorin prefiksin `/api/v1/hospitals/workflow`. Kllapat gjarpërore shënojnë parametrat e path-it ose listën e veprimeve të përcaktuara.

| Fusha | Operacionet | Numri |
| --- | --- | ---: |
| Bazë | GET `/`, `/health`, `/health/ready`, `/auth/me`, `/identity/profile`, `/identity/hospitals`, `/hospitals/context`, `/hospitals/permissions` | 8 |
| Kërkesat | GET dhe POST `/requests`, GET `/requests/{requestId}`, POST `/requests/{requestId}/{complete,cancel}` | 5 |
| Detyrat | GET dhe POST `/requests/{requestId}/tasks`, GET `/tasks`, GET `/tasks/{taskId}`, POST `/requests/{requestId}/tasks/{taskId}/start`, POST `/tasks/{taskId}/{submit,complete,cancel}` | 8 |
| Caktimet | GET dhe POST `/tasks/{taskId}/assignments`, GET `/tasks/{taskId}/assignments/{assignmentId}`, POST `/tasks/{taskId}/reassign`, POST `/assignments/{assignmentId}/{accept,reject}` | 6 |
| Verifikimi | GET `/verifications/pending`, `/tasks/{taskId}/verifications`, `/verifications/{verificationId}`, POST `/tasks/{taskId}/verification/{approve,reject}` | 5 |
| Varësitë | GET dhe POST `/tasks/{taskId}/dependencies` | 2 |
| Eskalimet | GET dhe POST `/tasks/{taskId}/escalations`, GET `/escalations/{escalationId}`, POST `/escalations/{escalationId}/resolve` | 4 |
| **Gjithsej** | **38 operacione në 33 rrugë** | **38** |

RLS, SQL dhe lejet për secilën komandë dokumentohen në kontratat e dy pakove. Për të krahasuar pajtueshmërinë, u hoqën përkohësisht vetëm gjashtë rrugët e shtuara nga një kopje e specifikimit në memorie. SHA-256 i 27 operacioneve dhe komponentëve rezultoi `bc205867b8c72d3c316b68b079502148a110a8044c61e6d65c42f9f73a956cc2`, i njëjtë me artefaktin P05.01. [OpenAPI](openapi.json)

## Matrica WF-API-01–WF-API-20

| Kriteri | Fusha | Implementimi | SQL autoritativ | Kontrata HTTP | Prova pozitive dhe negative | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WF-API-01 | Integrimi i prodhimit | WorkflowModule | Wrapper-at Workflow | 19 operacionet P05.01 | Artefakti ekzekutoi rrugët reale. Kontrolluesit e provave morën 404. | PASS | Fushëveprimi HTTP i miratuar. |
| WF-API-02 | Krijimi i kërkesës | WorkflowRequestsController | create_request | POST /requests | CLEANING dhe PATIENT_ASSISTANCE u krijuan në scope të vlefshëm. Kategoritë e dedikuara dhe konteksti i huaj u refuzuan. | PASS | Katalogu dinamik mbetet i shtyrë. |
| WF-API-03 | Leximi i kërkesave | WorkflowReadsService | read_request dhe RLS | GET /requests dhe /requests/{requestId} | Lista vetjake, detajet dhe faqosja kaluan. Aktori pa lidhje mori 404. | PASS | Konteksti riverifikohet për çdo faqe. |
| WF-API-04 | Lifecycle-i i kërkesës | WorkflowRequestsService | finish_request | POST /requests/{requestId}/complete dhe /cancel | Kërkesa e gatshme u mbyll. Detyrat aktive, verifikimi dhe versioni i vjetruar bllokuan mbylljen. | PASS | Mbyllja varet nga kushtet native. |
| WF-API-05 | Krijimi i detyrës | WorkflowContextService | create_task | POST /requests/{requestId}/tasks | U krijua detyra me versionin e saktë të kërkesës. Kodi i dyfishtë dhe prindi i huaj u refuzuan. | PASS | Departamenti dhe minimumi i verifikimit kontrollohen në SQL. |
| WF-API-06 | Detajet dhe inbox-i | WorkflowReadsService | read_task dhe RLS | GET /tasks, /tasks/{taskId}, /requests/{requestId}/tasks | Inbox-i ktheu caktimin aktiv vetjak. Detyra e paautorizuar mori 404. | PASS | Detajet kufizohen në projeksionin publik. |
| WF-API-07 | Caktimi | WorkflowAssignmentsService | assign_task | POST /tasks/{taskId}/assignments | Punonjësi i përshtatshëm mori ofertën. Ofertat konkurruese dhanë 201 dhe 409. | PASS | Përshtatshmëria kontrollohet në databazë. |
| WF-API-08 | Pranimi dhe refuzimi | WorkflowAssignmentsService | respond_assignment | POST /assignments/{assignmentId}/accept dhe /reject | Pronari i ofertës pranoi ose refuzoi. Një punonjës tjetër mori 404. | PASS | Kërkohet caktimi aktual për pranim. |
| WF-API-09 | Historiku i caktimeve | WorkflowAssignmentsController | assign_task dhe RLS read_task | POST /tasks/{taskId}/reassign dhe GET /tasks/{taskId}/assignments dhe /assignments/{assignmentId} | Ricaktimi ruajti REVOKED dhe refuzimi ruajti REJECTED. Pranimi i vjetër pas ricaktimit u refuzua. | PASS | Tërheqja e pavarur kërkon kontratë native. |
| WF-API-10 | Ekzekutimi i detyrës | WorkflowContextService | advance_task | POST /requests/{requestId}/tasks/{taskId}/start dhe /tasks/{taskId}/{submit,complete,cancel} | U provuan tranzicionet fikse. Përfundimi para verifikimit u refuzua. | PASS | Vendimet e verifikimit lidhen nga P05.02. |
| WF-API-11 | Lidhjet prind–fëmijë | WorkflowContextService dhe WorkflowReadsService | read_request, read_task dhe task_parent | Nisja e detyrës dhe detaji i caktimit sipas prindit | Prindi real pranohet. Prindi i gabuar i detyrës ose caktimit jep 404. | PASS | Tenant-i rrjedh nga konteksti i besuar. |
| WF-API-12 | Kufijtë e domenit | WorkflowRequestsController dhe WorkflowAssignmentsService | require_generic_task dhe require_generic_request nga wrapper-at | Krijimi i kërkesës dhe komandat e detyrës | Rrjedha gjenerike kaloi. Hygiene dhe kodet e specializuara u refuzuan në kufij të ndryshëm. | PASS | Rutinat e domeneve mbeten hyrjet autoritative. |
| WF-API-13 | Idempotenca | ContextualOperationService dhe shërbimet Workflow | claim dhe retain_result në rutinat native | Idempotency-Key në çdo POST Workflow | Krijimi dhe refuzimi u riparaqitën. Payload-i i ndryshuar dhe pranimi pas revokimit u refuzuan. | PASS | Aplikohet autorizimi aktual. |
| WF-API-14 | Versionet dhe konkurrenca | WorkflowContextService | require_version dhe lock_request | version në komandat e detyrës, caktimit dhe kërkesës | Versioni i saktë pranohet. Konkurrenca ose versioni i vjetruar prodhoi 409. | PASS | Vetëm START ka retry të konfirmuar. |
| WF-API-15 | Auditimi dhe outbox | Të gjitha komandat Workflow | record_change | Rezultatet e komandave dhe rollback | Efektet semantike dhe auditimi dhanë të njëjtin UUID. Dështimet lanë gjendjen dhe claim-in të paprekur. | PASS | Versionimi i pastër regjistrohet në audit. |
| WF-API-16 | Autorizimi kontekstual | HospitalContextService dhe ContextualOperationService | own_active_hospital_memberships, RLS dhe evaluatorët IAM | Bearer, X-Hospital-Id dhe lejet në secilën rrugë | Identitetet e kontekstit kaluan. Leja, lidhja dhe tenant-i i revokuar u refuzuan. | PASS | Provat përdorën identitete sintetike. |
| WF-API-17 | Faqosja dhe projeksioni | WorkflowReadsService | SELECT nën RLS dhe renditje created_at, id | Query i listave dhe cursor i nënshkruar | Vazhdimi UTC, filtri dhe projeksioni kaluan. Cursor-i jashtë scope-it u refuzua. | PASS | Listat kufizohen në rezultatet e dukshme. |
| WF-API-18 | OpenAPI i prodhimit | DocumentHttpOperation dhe inventari NestJS | Binding-et e dokumentuara P05.01 | 19 operacionet P05.01 | Krahasimi i SHA-256 konfirmoi kontratat pararendëse. Testet e drift-it refuzuan kontratat e rreme. | PASS | Specifikimi mbulon rrugët e implementuara. |
| WF-API-19 | Regresioni dhe artefakti | Suita unit, HTTP, PostgreSQL dhe build | 21 migrimet dhe manifesti historik | 27 operacionet pararendëse | Regresioni ruajti inventarin. Smoke provoi sukseset dhe refuzimet në artefaktin e kompiluar. | PASS | Mjedis i izoluar loopback. |
| WF-API-20 | Kontrata për P05.02 | Dokumentimi P05.01 dhe WorkflowModule | verify_task, add_dependency, escalate_task, resolve_escalation | SUBMIT dhe rrugët e reja P05.02 | Dorëzimi u përdor për ciklin e integruar. SELECT i paautorizuar mbeti i bllokuar. | PASS | P05.02.01 lidh historikun me rutinat e migrimit 22. |

[Provat P05.01](workflow-api-requests-tasks-assignments.md#matrica-wf-api-01wf-api-20) · [Testet e ruajtura të Workflow](../../backend/test/database/workflow.db-spec.ts)

## Matrica WF-COMP-01–WF-COMP-18

| Kriteri | Fusha | Implementimi | SQL autoritativ | Kontrata HTTP | Prova pozitive dhe negative | Statusi | Kufizimi |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WF-COMP-01 | API-ja e verifikimit | WorkflowObligationsController dhe WorkflowReadsService | verify_task, advance_task, read_verifications dhe read_task | GET /verifications/pending, GET /tasks/{taskId}/verifications, GET /verifications/{verificationId} dhe dy komandat e vendimit | Historiku dha vendime të ndara dhe versionet e dorëzimit. Aktori pa leje, detyra e palidhur dhe tenant-i tjetër u refuzuan. | PASS | Versioni i dorëzuar është null kur auditimi mungon ose është i paqartë. |
| WF-COMP-02 | Verifikimi i pavarur | WorkflowObligationsService.decideVerification | verify_task dhe can_manage | POST /tasks/{taskId}/verification/{approve,reject} | Verifikuesi i pavarur pati sukses. I njëjti punonjës me rol menaxhimi, klinicisti pa scope dhe aktori i spitalit tjetër u refuzuan. | PASS | Pavarësia i përket vendimit autoritativ SQL. |
| WF-COMP-03 | Miratimi dhe refuzimi | WorkflowObligationsService.decideVerification | verify_task | Dy komandat e vendimit | Vendimet krijuan APPROVED dhe REJECTED. Versioni i vjetër dhe vendimi i dytë me çelës të ri dhanë 409. | PASS | Vendimet ruhen në databazë. |
| WF-COMP-04 | Korrigjimi | WorkflowObligationsController dhe WorkflowTasksController | verify_task dhe advance_task për SUBMIT | POST /tasks/{taskId}/verification/reject dhe /submit | Puna kaloi në IN_PROGRESS dhe u dorëzua me provë të re. Përfundimi përpara korrigjimit u refuzua. | PASS | Caktimi i pranuar mbetet autoritativ. |
| WF-COMP-05 | Administrimi i varësive | WorkflowObligationsService dhe WorkflowReadsService | add_dependency, guard_dependency, read_dependencies dhe blocked | GET dhe POST /tasks/{taskId}/dependencies | Krijimi, faqosja në të dy drejtimet dhe statusi i paraardhësit u provuan. Ciklet u refuzuan dhe skaji i palidhur u fsheh. | PASS | Të dy llojet janë të detyrueshme. Heqja mungon nga kontrata native. |
| WF-COMP-06 | Parandalimi i ciklit | WorkflowObligationsService.addDependency | guard_dependency, kyçi i prindit dhe FK-të kompozite | POST /tasks/{taskId}/dependencies | Grafiku me tri detyra ruajti dy lidhje. Cikli dhe njëra nga lidhjet konkurruese morën 409 pa efekte anësore. | PASS | Grafiku ruhet në PostgreSQL. |
| WF-COMP-07 | Parakushtet e detyrueshme | WorkflowTasksController dhe WorkflowObligationsService | blocked dhe advance_task | POST për varësinë, nisjen, dorëzimin dhe përfundimin | FINISH_TO_START bllokoi nisjen. FINISH_TO_FINISH lejoi nisjen dhe bllokoi dorëzimin. Dorëzimi pas plotësimit pati sukses. | PASS | Ekzekutimi kontrollon gjendjen aktuale nën kyç. |
| WF-COMP-08 | Eskalimet e autorizuara | WorkflowObligationsService dhe WorkflowReadsService | escalate_task, resolve_escalation dhe read_escalations | GET dhe POST /tasks/{taskId}/escalations, GET /escalations/{escalationId} | Lista dhe detaji shfaqën statusin, destinacionin dhe zgjidhjen. Aktori pa marrëdhënie, caktimi i revokuar dhe destinacioni i huaj u refuzuan. | PASS | Lista kufizohet në detyrën e zgjedhur. |
| WF-COMP-09 | Integriteti i zgjidhjes | WorkflowObligationsService.resolveEscalation | resolve_escalation dhe task_parent | POST /escalations/{escalationId}/resolve | Dy riparaqitje konkurruese dhanë një zgjidhje. Aktori i paautorizuar dhe versioni i vjetruar u refuzuan. | PASS | Detyra përfundon me komandë veçmas. |
| WF-COMP-10 | Mbyllja e kërkesës | WorkflowRequestsService | finish_request dhe ready_to_close | POST /requests/{requestId}/complete | Mbyllja u bë pas punëve të detyrueshme. Varësia, puna e paplotë, verifikimi, eskalimi dhe versioni i vjetër e bllokuan. | PASS | Anulimi ka kushtet e veta native. |
| WF-COMP-11 | Projeksionet e autorizuara | WorkflowReadsService | read_task dhe rutinat e migrimit 22 | Pesë GET-et për histori, grafik dhe eskalim | Faqet UTC ruajtën rendin dhe filtret. Cursor-i dhe burimi i ruajtur u refuzuan pas revokimit të profilit, anëtarësisë ose rolit. Ricaktimi konkurrues bëri qasjen 404. | PASS | SELECT direkt vazhdon të japë 42501. |
| WF-COMP-12 | Lifecycle-i i integruar | WorkflowModule dhe AppModule | Rutinat e lifecycle-it dhe read_verifications, read_dependencies, read_escalations | Rrjedha nga kërkesa te mbyllja dhe leximet e historikut | Dorëzimi, refuzimi, korrigjimi, miratimi, varësia dhe zgjidhja u provuan. Leximet dhanë vendimet dhe efektet e ruajtura. Mbyllja e parakohshme u refuzua. | PASS | Provat përdorin kërkesa dhe identitete sintetike. |
| WF-COMP-13 | Mbrojtja e domenit | WorkflowObligationsController dhe wrapper-at native | require_generic_task dhe trigger-at e dedikuar | Komandat P05.02 kundrejt punës Hygiene | Hygiene zgjidhi eskalimin përmes vetes. API-ja gjenerike refuzoi vendimin, varësinë, hapjen dhe zgjidhjen. Radha e përjashtoi punën. | PASS | Modulet e tjera u ushtruan nga regresionet e tyre. |
| WF-COMP-14 | Transaksionet dhe replay | WorkflowObligationsService dhe ContextualOperationService | claim, retain_result dhe record_change | Idempotency-Key dhe version në pesë POST-et | Riparaqitja identike ruajti efektin. Ndryshimi i fingerprint-it, revokimi dhe lidhja e pavlefshme u refuzuan pa audit ose outbox shtesë. | PASS | Komandat e reja ekzekutohen me një tentativë automatike. |
| WF-COMP-15 | Autorizimi dhe RLS | HospitalContextService, guard-et dhe WorkflowReadsService | IAM, read_task dhe can_manage | Bearer, X-Hospital-Id, ALL dhe konteksti i transaksionit | Scope-i i autorizuar pati sukses. Revokimi midis guard-it e transaksionit, vetëverifikimi dhe qasja e huaj u refuzuan. | PASS | Grantet dhe politikat e migrimeve ruhen. |
| WF-COMP-16 | OpenAPI | WorkflowObligationsController dhe openapi.json | Wrapper-at e mutacioneve dhe tri rutinat e leximit | 38 operacione në 33 rrugë | Specifikimi shtoi pesë GET-et dhe ruajti SHA-256 e 33 kontratave pararendëse. Provat validuan statuset pozitive dhe refuzimet. | PASS | Specifikimi mbulon rrugët e regjistruara të prodhimit. |
| WF-COMP-17 | Regresioni dhe artefakti | Testet backend dhe smoke në dist/main.js | Prisma, migrimi 22 dhe katalogu PostgreSQL 18 | Pesë lexime dhe 33 operacione pararendëse | Regjistri i provave P05.02.01 mbulon krahasimin e inventarëve, deploy, API-në reale dhe readiness pas ndalimit të databazës. | PASS | Mjedis i izoluar me provider HTTPS sintetik. |
| WF-COMP-18 | Pranimi dhe dorëzimi | Dokumentet P05.01, P05.02, P05.02.01 dhe ky raport | Kontratat Workflow dhe autorizimi pronar i domeneve | Kontratat e prodhimit dhe guida P06–P14 | Historiku, varësitë dhe eskalimet janë të lexueshme në scope. Katalogu origjinal i identifikuesve mbetet i pagjetur. | PASS | Kategoritë dinamike dhe integrimet reale mbeten të shtyra. |

Provat përdorin kontrolluesit e prodhimit, principalin runtime dhe role sintetike. Migrimi 22 ruan kufirin SELECT me `42501` dhe shton vetëm thirrjet e autoritetit të kufizuar. [HTTP E2E](../../backend/test/workflow-api.e2e-spec.ts) · [PostgreSQL Workflow](../../backend/test/database/workflow.db-spec.ts) · [Mbrojtja e Hygiene](../../backend/test/database/cleaning.db-spec.ts)

## Provat e artefaktit në P05.02

Artefakti `dist/main.js` u nis me `NODE_ENV=production`, principal runtime, PostgreSQL 18 në loopback dhe autentikim HTTPS sintetik. Tetë operacionet bazë, 19 operacionet e P05.01 dhe gjashtë operacionet e P05.02 dhanë përgjigje suksesi të vlefshme sipas OpenAPI. Prova kontrolloi statusin, projeksionin, korrelacionin dhe `Cache-Control: no-store`. Specifikimi i gjeneruar ka SHA-256 `7c418479ec1f91cd1c57a158ae2a3c0b1cbae8e6dda6f1223faf843994817bdd`.

| Operacion P05.02 | Statuset e verifikuara në artefakt |
| --- | --- |
| `POST /tasks/{taskId}/dependencies` | 200, 403, 409 |
| `GET /verifications/pending` | 200, 403 |
| `POST /tasks/{taskId}/verification/reject` | 200, 403 |
| `POST /tasks/{taskId}/verification/approve` | 200, 409 |
| `POST /tasks/{taskId}/escalations` | 200, 409 |
| `POST /escalations/{escalationId}/resolve` | 200, 403, 409 |

Rrjedha krijoi dy detyra, u përpoq të niste punën para paraardhësit, kreu paraardhësin dhe vazhdoi me dorëzim, refuzim, korrigjim, ridorëzim dhe miratim. Vendimi i përsëritur ktheu të njëjtin ID. Versioni i vjetër dha 409. Eskalimi i pazgjidhur bllokoi përfundimin. Pas zgjidhjes, detyra mbeti `VERIFIED` deri në komandën e përfundimit dhe kërkesa u mbyll pas saj. PostgreSQL konfirmoi dy vendime të dallueshme dhe auditin me outbox-in e zgjidhjes.

Kontrolli i liveness dhe readiness dha 200 me databazën aktive. Pas ndalimit, liveness dha 200, readiness 503 dhe konteksti spitalor 503. Rrugët e provave, Swagger, HTTP OpenAPI dhe leximet e shtyra kthyen 404. Refuzimet e sinkronizimit të identitetit për nënshkrim të pavlefshëm dhe event të vjetruar ose të bllokuar prodhuan kodet e pritshme 1 dhe 2. Smoke përfundoi me 0.

## Databaza, migrimet dhe varësitë npm në P05.02

Deploy në bazë të pastër instaloi 21 migrime. Deploy i përsëritur raportoi zero në pritje dhe Prisma diff ishte bosh. Krahasimi SHA-256 gjeti të 21 migrimet identike me bazën P05.01. Migrimi i fundit është `20261205100000_integrate_patient_self_access_context`, SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. Hash-et e skemës Prisma, manifestit npm, lockfile-it dhe hyrjes mobile përputhen me bazën. [Regjistri i migrimeve](database-integration.md)

Katalogu përfshin 17 skema, 245 tabela me RLS, 261 politika, 632 foreign keys, 3,146 kufizime dhe 845 indekse. Inventari IAM konfirmoi 23 role, 338 leje dhe 776 lidhje rol–leje. Grantet e runtime, identity sync dhe notification worker mbulojnë përkatësisht 408, 5 dhe 9 rutina. Inventari P04–P05 verifikoi 17 binding-e dhe grantet për shtatë tabela Workflow. `42501` u riprodhua për secilën tabelë të pambuluar me principalin real runtime.

Prisma CLI, Client dhe Adapter PG mbeten në 7.10.1. Zod mbetet në 4.6.7. Përgatitja dhe instalimi offline verifikuan të njëjtat 132 paketa runtime, versione dhe hash-e integriteti si P05.01. Të dy auditimet npm raportuan **0 → 0 gjetje**. [Raporti i varësive](../../backend/DEPENDENCY-SECURITY.md)

## Dështimet e vëzhguara në P05.02

- Kontrolli fillestar HTTP u nis përpara përditësimit të OpenAPI dhe tre prova zbuluan drift. Gjenerimi prodhoi kontratat e gjashtë operacioneve reale. Të 30 provat e fokusuara kaluan më pas.
- Sandbox-i i Windows bllokoi nisjen e `initdb`. Provat PostgreSQL u ekzekutuan në instanca të izoluara loopback me lejen e mjedisit. Auditimet brenda sandbox-it morën gabim rrjeti. Riprova e autorizuar kundrejt regjistrit publik npm dha kod 0 për të dy komandat.
- Suite e fokusuar me databazë gjeti katër dështime. Hartëzimi pas transaksionit humbiste diagnostikën SQL dhe kthente kod tepër të përgjithshëm për versionin, fingerprint-in dhe destinacionin e papërshtatshëm. Hartëzimi tani kryhet brenda thirrjes së transaksionit. Prova e auditit u korrigjua për të kontrolluar veçmas ngjarjet semantike dhe `revision_changed`, sipas trigger-it ekzistues.
- Riprova zbuloi emrin e shkurtuar të indeksit unik të varësisë në PostgreSQL. Hartëzimi përdor identifikuesin real `task_dependencies_hospital_id_request_id_task_id_predecesso_key`. Prova ruajti pritjen 409 për dublikimin dhe kaloi bashkë me ciklin, vetëvarësinë dhe zëvendësimin mes kërkesave ose spitaleve.
- Kontrolli TypeScript identifikoi tipin tepër të gjerë të çelësit në një fixture. Fixture përdor tani tipin UUID të kthyer nga `randomUUID`. Prisma validate refuzoi fillimisht emrin sintetik pa prapashtesën `_test` dhe kaloi me emrin e vlefshëm loopback.

## Skedarët P05.02

**4 të krijuar**

- `backend/src/modules/workflow/workflow-obligations.controller.ts`
- `backend/src/modules/workflow/workflow-obligations.service.ts`
- `docs/architecture/workflow-api-verifications-dependencies-escalations.md`
- `docs/architecture/shared-workflow-backend-acceptance.md`

**12 të modifikuar**

- `AGENTS.md`
- `docs/architecture/overview.md`
- `docs/architecture/openapi.json`
- `backend/scripts/inspect-transaction-bindings.mjs`
- `backend/src/modules/contextual-access/workflow-errors.ts`
- `backend/src/modules/workflow/workflow-contracts.ts`
- `backend/src/modules/workflow/workflow-contracts.spec.ts`
- `backend/src/modules/workflow/workflow-reads.service.ts`
- `backend/src/modules/workflow/workflow.module.ts`
- `backend/test/workflow-api.e2e-spec.ts`
- `backend/test/database/workflow.db-spec.ts`
- `backend/test/database/cleaning.db-spec.ts`

## Regresioni i P05.02

| Suita | Skedarë | Pararendëse | Të reja | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 19 | 217 | 1 | 218 | 0 | 0 |
| HTTP E2E | 12 | 182 | 6 | 188 | 0 | 0 |
| PostgreSQL 18 | 22 | 581 | 8 | 589 | 0 | 0 |
| **Gjithsej** | **53** | **980** | **15** | **995** | **0** | **0** |

Krahasimi i raporteve Vitest kontrolloi skedarin, grupin, titullin dhe numrin e paraqitjeve. Rasti i mëparshëm për rrugët e pambuluara ruajti pritjet 404 për leximet e shtyra dhe rrugët teknike. POST i autorizuar për shtim varësie tani verifikohet si komandë e dokumentuar në vend të rrugës së pambuluar. Prova PostgreSQL përdori `POSTGRES_BIN=C:/Program Files/PostgreSQL/18/bin` dhe `TZ=Europe/Berlin`.

Gjashtë operacionet e prodhimit dhe cikli i provuar janë gati për integrim në kufijtë e autorizuar të P06. Leximet e bllokuara mbeten parakusht për ekranet që kërkojnë zbulimin, detajet dhe historikun e detyrimeve. Katër nga 38 kriteret teknike janë `PARTIAL` dhe 34 janë `PASS`. Provat vlejnë për mjedisin e izoluar me të dhëna sintetike. [Guida P06–P14](workflow-api-verifications-dependencies-escalations.md#dorëzimi-për-p06p14)

## Komandat dhe kodet e daljes në P05.02

`<prova>` tregon direktorinë e izoluar të provave dhe artefaktit. Komandat operuan nga `backend/` përveç atyre me vendndodhje të shënuar. Komandat e migrimit u thirrën nga smoke mbi instancën loopback. Auditimet përdorën regjistrin publik npm.

| Komanda | Dalja | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate` | 0 | Hook-u thirri npm run build, prisma generate dhe nest build. U gjenerua Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Oxlint me analizën e tipeve. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | TypeScript backend. |
| `.\node_modules\.bin\tsc.cmd --noEmit` | 0 | TypeScript nga mobile/. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 218 raste. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 188 raste. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 589 raste në 502.03 sekonda. |
| `node <prova>/compare-inventory.mjs` | 0 | Inventari i saktë ruajti të 980 rastet pararendëse. |
| `npm.cmd run openapi:validate` | 0 | OpenAPI 3.1.2, skemat dhe referencat. |
| `node scripts/openapi.mjs check` | 0 | Përputhje e grafit të nisjes, DTO-ve, autorizimit dhe specifikimit të gjeneruar. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu IAM. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | 17 binding-e dhe shtatë tabela të kontrolluara. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma me konfigurim sintetik loopback. |
| `Get-FileHash -Algorithm SHA256` | 0 | 21/21 migrime, skema Prisma, varësitë, hyrja mobile dhe artefakti OpenAPI. |
| `npm.cmd run prepare:runtime -- <prova>/artifact-live` | 0 | Artefakti i kompiluar dhe lockfile runtime. |
| `npm.cmd --prefix <prova>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa runtime. |
| `node <prova>/smoke.mjs` | 0 | 33 operacione të thirrura në artefakt, TLS sintetik dhe kufijtë e prodhimit. |
| `initdb, pg_ctl start, psql dhe pg_ctl stop brenda smoke` | 0 | Instancë e pastër e izoluar, principalët, katalogu dhe ndalimi. |
| `prisma migrate deploy në vendosjen e pastër dhe përsëritjen` | 0 / 0 | 21 migrime dhe zero në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Diff bosh. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje runtime. |
| `git diff --check dhe git status --short --branch` | 0 / 0 | Kontrollet nga rrënja e repository-t. |

### Gjendja e punës lokale

`git status --short --branch` konfirmoi degën `feature/hospitalflow-one-architecture` dhe të njëjtat 37 hyrje të gjendjes paraprake, 10 skedarë të modifikuar dhe 27 hyrje të paversionuara. `git diff --check` dha kod 0 dhe njoftime LF/CRLF për `AGENTS.md` dhe hyrjen mobile. Hyrja mobile ka hash-in pararendës. Skedarët e rinj dhe të modifikuar nga P05.02 u kontrolluan edhe drejtpërdrejt për trailing whitespace.

## Verifikimi teknik P05.02.01

### Sjellja para dhe pas migrimit

Me migrimin 21, katër SELECT-et direkte mbi tabelat e verifikimit, varësive, eskalimit dhe kategorive përfunduan me `42501` për principalin runtime. Tri rutinat e reja mungonin nga katalogu. Evaluatori RLS lejonte detyrën e menaxhuar, ndërsa detyra e palidhur dhe ID-ja inekzistuese jepnin `false`. Punonjësi i zakonshëm kishte kontekstin e detyrës, por pa lejen efektive `workflow.task.verify`. Këto prova ndajnë ACL-në teknike, lejen e rolit, marrëdhënien me burimin dhe ekzistencën e rekordit.

Me migrimin 22, historia dhe detajet përdorin vetëm `EXECUTE` në tri rutinat e autorizuara. Në provën inkrementale, para vendosjes u krijuan evidenca refuzimi dhe miratimi, varësia, eskalimi i hapur dhe i zgjidhur, auditi dhe outbox-i. Krahasimi pas vendosjes dhe përsëritjes ruajti të gjithë rreshtat dhe të 21 checksum-et. Provat konfirmuan që SELECT direkt, thirrja e helper-it privat, leximi pa identitet dhe qasja e roleve teknike të palidhura mbetën të kufizuara.

Një cursor i vlefshëm u refuzua pas revokimit të profilit, anëtarësisë ose rolit ndërmjet guard-it dhe operacionit. Leximi tjetër priti mbi kyçjen reale të kërkesës gjatë ricaktimit. Pas commit-it, punonjësi i mëparshëm mori 404 dhe i caktuari i ri lexoi eskalimin. Transaksioni me snapshot të fiksuar dha `40001`. Prova e lidhjes së ripërdorur konfirmoi pastrimin e subjektit lokal.

### Artefakti i prodhimit

Smoke ekzekutoi `dist/main.js` me `NODE_ENV=production`, PostgreSQL 18 të izoluar në loopback dhe autentikim HTTPS sintetik. Të 30 operacionet Workflow dhe tetë operacionet bazë dhanë përgjigje suksesi të vlefshme sipas OpenAPI. Leximet e reja u thirrën pas rrjedhës së plotë të korrigjimit, plotësimit të varësisë dhe zgjidhjes së eskalimit.

| Operacioni i ri | Statuset e verifikuara |
| --- | --- |
| `GET /tasks/{taskId}/verifications` | 200, 403 |
| `GET /verifications/{verificationId}` | 200, 404 |
| `GET /tasks/{taskId}/dependencies` | 200, 404 |
| `GET /tasks/{taskId}/escalations` | 200 |
| `GET /escalations/{escalationId}` | 200, 404 |

Prova konfirmoi historikun me dy vendime dhe versionet e tyre, gjendjen `COMPLETED` të paraardhësit dhe destinacionin e aktorin e zgjidhjes. Pas ndalimit të PostgreSQL, `/health` ktheu 200 dhe `/health/ready` ktheu 503. Rrugët teknike, testuesit, Swagger dhe OpenAPI HTTP kthyen 404. SHA-256 i OpenAPI 3.1.2 është `1709338e2c31e655c6c234c31cfd811cd5c2f73ae01d3c0bf16e7a677fc3ae8b`. [Specifikimi i gjeneruar](openapi.json)

### Migrimi, katalogu dhe varësitë

`20261205110000_integrate_workflow_authorized_read_contracts` ka SHA-256 `5409335e2ee2492b52dcaa4a21cc108785b9ef6c6c31c45bdf5c9061762bc20c`. Vendosja nga e para aplikoi 22 migrime, përsëritja la zero në pritje dhe Prisma diff ishte bosh. U krahasuan veçmas të 21 SHA-256 pararendëse, skema Prisma, manifesti npm, lockfile-i dhe hyrja mobile.

| Inventari PostgreSQL | Migrimi 21 | Migrimi 22 |
| --- | ---: | ---: |
| Skema domeni | 17 | 17 |
| Tabela me RLS | 245 | 245 |
| Politika RLS | 261 | 261 |
| Role IAM | 23 | 23 |
| Leje | 338 | 338 |
| Hartëzime rol–leje | 776 | 776 |
| Rutina runtime | 408 | 411 |
| Rutina identity sync | 5 | 5 |
| Rutina notification worker | 9 | 9 |

Tre rutinat u krijuan nën pronarin e dedikuar të migrimeve, me `SECURITY DEFINER` dhe `search_path = pg_catalog, pg_temp`. Katër helper-at mbeten privatë. Krahasimi i manifestit përputhi çdo hyrje historike pas heqjes së vetëm tri rutinave runtime të shtuara. Numri i foreign keys, kufizimeve dhe indekseve mbeti përkatësisht 632, 3,146 dhe 845. [Manifesti i operacioneve](database-operation-manifest.json) · [Regjistri i migrimeve](database-integration.md#regjistri-i-migrimit-p050201)

Prisma CLI, Client dhe Adapter PG mbetën në 7.10.1. Zod mbeti në 4.6.7. Artefakti i izoluar instaloi të njëjtat 132 paketa runtime me po ato versione dhe integritete. Auditimet npm raportuan **0 → 0 gjetje**.

### Korrigjimet gjatë validimit

- Prova fillestare e inventarit HTTP numëroi 31 operacione pararendëse, sepse filtronte vetëm sipas rrugës dhe hoqi edhe dy POST-et që ndajnë URL me GET-et e reja. Krahasimi përdor metodën dhe rrugën, duke ruajtur pohimin për të 33 kontratat.
- Lint identifikoi një lloj tepër të gjerë në renditjen e rezultatit sintetik. Tipi i identifikuesit u bë eksplicit dhe lint-i final përfundoi me kod 0.
- Krahasimi fillestar i inventarit dështoi për pesë tituj të parametrizuar me UUID sintetike të ndryshme ndërmjet ekzekutimeve. Titujt u stabilizuan sipas komandës. Krahasimi e lidh secilin titull historik me veprimin përkatës sipas skedarit, grupit, rendit të regjistrimit dhe rrugës burimore. Suita HTTP e plotë u ekzekutua sërish dhe 190 rastet kaluan.
- Provat historike ruajnë pohimet për migrimet dhe pranojnë vetëm shtesën e pritur 22. Suita e dedikuar P03.05.01 vendos deri në migrimin 21 për provën e saj të ndryshimit të vetëm të vetëqasjes. Provat P05.02.01 kontrollojnë veçmas kalimin e populluar 21 → 22 dhe krahasimin e plotë të katalogut.

### Skedarët P05.02.01

**1 i krijuar**

- `backend/prisma/migrations/20261205110000_integrate_workflow_authorized_read_contracts/migration.sql`

**36 të modifikuar**

- `AGENTS.md`
- `backend/prisma/migrations/README.md`
- `backend/scripts/inspect-transaction-bindings.mjs`
- `backend/src/modules/workflow/workflow-contracts.ts`
- `backend/src/modules/workflow/workflow-contracts.spec.ts`
- `backend/src/modules/workflow/workflow-obligations.controller.ts`
- `backend/src/modules/workflow/workflow-reads.service.ts`
- `backend/test/workflow-api.e2e-spec.ts`
- `backend/test/database/ambulance.db-spec.ts`
- `backend/test/database/appointment.db-spec.ts`
- `backend/test/database/authorization.db-spec.ts`
- `backend/test/database/care.db-spec.ts`
- `backend/test/database/cleaning.db-spec.ts`
- `backend/test/database/communication.db-spec.ts`
- `backend/test/database/coordination.db-spec.ts`
- `backend/test/database/database-integration.db-spec.ts`
- `backend/test/database/emergency.db-spec.ts`
- `backend/test/database/equipment.db-spec.ts`
- `backend/test/database/hospital-context.db-spec.ts`
- `backend/test/database/hospital.db-spec.ts`
- `backend/test/database/identity-sync.db-spec.ts`
- `backend/test/database/laboratory.db-spec.ts`
- `backend/test/database/nutrition.db-spec.ts`
- `backend/test/database/patient-self-access.db-spec.ts`
- `backend/test/database/pharmacy.db-spec.ts`
- `backend/test/database/postgres-fixture.ts`
- `backend/test/database/radiology.db-spec.ts`
- `backend/test/database/transport.db-spec.ts`
- `backend/test/database/workflow.db-spec.ts`
- `docs/architecture/backend-database-contracts.md`
- `docs/architecture/database-integration.md`
- `docs/architecture/database-operation-manifest.json`
- `docs/architecture/openapi.json`
- `docs/architecture/overview.md`
- `docs/architecture/shared-workflow-backend-acceptance.md`
- `docs/architecture/workflow-api-verifications-dependencies-escalations.md`

### Regresioni përfundimtar dhe pranimi

| Suita | Skedarë | Pararendëse | Të reja | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 19 | 218 | 1 | 219 | 0 | 0 |
| HTTP E2E | 12 | 188 | 2 | 190 | 0 | 0 |
| PostgreSQL 18 | 22 | 589 | 9 | 598 | 0 | 0 |
| **Gjithsej** | **53** | **995** | **12** | **1007** | **0** | **0** |

Krahasimi konfirmoi të 995 rastet paraprake. Prova PostgreSQL përdori `POSTGRES_BIN=C:/Program Files/PostgreSQL/18/bin` dhe `TZ=Europe/Berlin`. `WF-COMP-01`, `WF-COMP-05`, `WF-COMP-08` dhe `WF-COMP-11` kaluan nga PARTIAL në PASS pas migrimit dhe provave të autorizimit. Të **38 kriteret teknike P05** kanë evidencë PASS në fushëveprimin lokal. Katalogu origjinal i identifikuesve funksionalë mbetet i padisponueshëm dhe kategoria dinamike mbetet e shtyrë. [Matrica e konsoliduar](#matrica-wf-api-01wf-api-20)

P06 mund të përdorë kërkesat `PATIENT_ASSISTANCE` me lidhjen vetjake të verifikuar dhe episodin aktiv, listën vetjake dhe kontratat e stafit sipas roleve dhe kontekstit. Komandat e domenit ruajnë autoritetin mbi evidencat e tyre. Provat mbulojnë ambientin sintetik të izoluar. [Dorëzimi për P06](workflow-api-verifications-dependencies-escalations.md#dorëzimi-për-p06p14)

### Komandat dhe kodet e daljes në P05.02.01

`<prova>` tregon direktorinë e izoluar të raporteve dhe artefaktit. Komandat u nisën nga `backend/`, përveç kontrolleve me vendndodhje të shënuar. Gjenerimi i manifestit përdori `HOSPITALFLOW_WRITE_DB_MANIFEST=1` në provën e fokusuar të katalogut. Regresioni e krahasoi sërish manifestin në mënyrën normale. Deploy dhe diff u kryen mbi instanca sintetike në loopback.

| Komanda | Dalja | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate` | 0 | Gjenerimi përdori hook-un `npm run build`, Prisma Client 7.10.1 dhe `nest build`. |
| `npm.cmd run lint` | 0 | Backend dhe teste me analizë tipesh. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | Backend. |
| `.\node_modules\.bin\tsc.cmd --noEmit nga mobile/` | 0 | Aplikacioni mobil. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 219 raste. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 190 raste pas stabilizimit të titujve. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 598 raste në 560.60 sekonda. |
| `node <prova>/compare-inventory.mjs` | 0 | 995 raste pararendëse dhe 12 të reja. |
| `npm.cmd run openapi:validate` | 0 | OpenAPI 3.1.2 dhe referencat e skemës. |
| `node scripts/openapi.mjs check` | 0 | Rrugët, DTO-të dhe metadata e autorizimit përputhen. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu IAM. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | 20 binding-e dhe grantet e shtatë tabelave Workflow. |
| `npm.cmd run prisma:validate` | 0 | Konfigurim sintetik në loopback. |
| `prisma migrate deploy në bazë të pastër, inkremental dhe i përsëritur` | 0 / 0 / 0 | 22 migrime, ruajtje e historikut dhe zero në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Diff bosh. |
| `Get-FileHash -Algorithm SHA256` | 0 | 21 checksum-e historike, migrimi 22, skema, varësitë dhe hyrja mobile. |
| `npm.cmd run prepare:runtime -- <prova>/artifact-live` | 0 | Artefakti i prodhimit dhe lockfile-i runtime. |
| `npm.cmd --prefix <prova>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa runtime. |
| `node <prova>/smoke.mjs` | 0 | 38 operacione, autentikim HTTPS sintetik dhe readiness pas ndalimit të databazës. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje runtime. |
| `git diff --check dhe git status --short --branch` | 0 / 0 | Kontrollet nga rrënja e repository-t. |

### Gjendja e degës

`git status --short --branch` konfirmoi degën `feature/hospitalflow-one-architecture` dhe të njëjtat 37 hyrje paraprake. `git diff --check` dha kod 0, me njoftime LF/CRLF për `AGENTS.md` dhe hyrjen mobile. Hash-i i hyrjes mobile përputhet me bazën.
