# P05.02 — API për verifikimet, varësitë dhe eskalimet Workflow

P05.02 shtoi pesë komanda dhe listën e detyrave në pritje të verifikimit. P05.02.01 shton pesë lexime për verifikimet, grafikun e varësive dhe eskalimet te i njëjti modul Workflow. Rutinat e kufizuara lexojnë vetëm projeksionet e autorizuara në PostgreSQL 18. [Pranimi i konsoliduar P05](shared-workflow-backend-acceptance.md)

## Kontrata HTTP

Rrugët janë relative ndaj `/api/v1/hospitals/workflow`. Çdo rrugë kërkon Bearer, profil aktiv, `X-Hospital-Id` dhe lejet e rreshtit përkatës. Komandat kërkojnë një `Idempotency-Key` UUID jozero dhe `version` integer nga 0 në 2,147,483,647. DTO-të janë strikte. Aktori, anëtarësia dhe spitali merren nga konteksti i besuar. [Kontrata e sigurisë](backend-security-contracts.md) · [OpenAPI 3.1.2](openapi.json)

| Metoda dhe rruga | Lejet | Kontrata SQL | Hyrja dhe përgjigjja 200 |
| --- | --- | --- | --- |
| `GET /verifications/pending` | `workflow.task.verify` dhe `workflow.task.read.assigned` | SELECT në `tasks` dhe `task_assignments` nën RLS, me `read_task` | Query me `requestId?`, `limit?`, `cursor?`. Faqe e detyrave gjenerike të dukshme në `PENDING_VERIFICATION`. |
| `POST /tasks/:taskId/verification/approve` | `workflow.task.verify` | `verify_task(h, task, true, version, key)` | `{version}` → `{verificationId}`. |
| `POST /tasks/:taskId/verification/reject` | `workflow.task.verify` | `verify_task(h, task, false, version, key)` | `{version}` → `{verificationId}`. |
| `POST /tasks/:taskId/dependencies` | `workflow.task.dependency.manage` | `add_dependency(h, task, predecessor, kind, version, key)` | `{version, predecessorId, kind}` → `{dependencyId}`. |
| `POST /tasks/:taskId/escalations` | `workflow.task.escalate` | `escalate_task(h, task, department, reason, version, key)` | `{version, destinationDepartmentId, reason}` → `{escalationId}`. |
| `POST /escalations/:escalationId/resolve` | `workflow.task.escalation.resolve` | `resolve_escalation(h, escalation, version, key)` | `{version}` → `{escalationId}`. |

Rutinat janë në `hospitalflow_workflow` dhe kthejnë UUID. Argumentet për `kind` dhe `reason` kanë tipat PostgreSQL `dependency_kind` dhe `escalation_reason`. Versioni i çdo komande në tabelë i përket detyrës. Në zgjidhje, rutina gjen detyrën nga eskalimi dhe spitali. Forma e komandës kthen identitetin e efektit të ruajtur me `data`, `meta.requestId`, `X-Request-Id` dhe `Cache-Control: no-store`. Komandat vazhdojnë të përdorin 200 si konfirmim me ID-në e efektit. [Inventari i binding-eve](../../backend/scripts/inspect-transaction-bindings.mjs) · [Manifesti SQL](database-operation-manifest.json)

P05.01 siguron 19 operacionet për kërkesa, detyra dhe caktime, përfshirë `SUBMIT`, `COMPLETE` dhe `CANCEL`. Me tetë operacionet bazë, P05.02 kishte 33 operacione në 30 rrugë. P05.02.01 e çon inventarin në 38 operacione në 33 rrugë. [Inventari P05.01](workflow-api-requests-tasks-assignments.md#operacionet-e-prodhimit) · [Inventari i konsoliduar](shared-workflow-backend-acceptance.md#inventari-http)

## Verifikimi dhe korrigjimi

`SUBMIT` krijon evidencën `PENDING` për aktorin e caktuar dhe kalon detyrën në `PENDING_VERIFICATION`. SQL kërkon punë të nisur, caktim të pranuar dhe plotësim të paraardhësve. Dy vendimet marrin detyrën dhe versionin aktual të dorëzuar. `verify_task` kyç kërkesën prind, verifikon scope-in e menaxhimit, kontrollon versionin dhe zgjedh rreshtin e vetëm në pritje. Anëtarësia që ka dorëzuar punën refuzohet edhe kur zotëron lejen e verifikimit.

`APPROVED` e lë detyrën `VERIFIED`. Ekzekutuesi mbyll punën më pas me `COMPLETE`. `REJECTED` e kthen detyrën në `IN_PROGRESS` me caktimin aktiv të pranuar. Ekzekutuesi korrigjon punën dhe përdor sërish `SUBMIT`. Prova e re ka UUID të veçantë, ndërsa vendimi i mëparshëm ruhet. Anulimi i autorizuar mund ta kalojë provën ende në pritje në `VOIDED`. [Lifecycle në databazë](shared-workflow.md#lifecycle-dhe-tranzicionet)

Radha publike lexon gjendjen e detyrës nga RLS dhe përjashton caktimin aktiv të vetë kërkuesit. Projekton `taskId`, `requestId`, `taskCode`, `status`, `version`, `createdAt` dhe `updatedAt`. Kthimi i detyrës jep versionin aktual dhe kontekstin e lejuar për shfaqje. Identifikuesi i vendimit vjen nga rezultati i komandës. Migrimi 22 autorizon historikun dhe detajet e minimizuara për verifikuesin me scope aktual.

## Varësitë dhe mbyllja

Krijimi i varësisë përdor një paraardhës nga kërkesa dhe spitali i të njëjtës detyrë. `FINISH_TO_START` bllokon fillimin derisa paraardhësi të jetë `COMPLETED`. Të dy llojet bllokojnë dorëzimin për verifikim dhe përfundimin para plotësimit të paraardhësit. `CANCELLED` është gjendje terminale pa përmbushje të varësisë. Nuk ka flamur HTTP për ta bërë lidhjen opsionale. SQL ruan unikësinë e çiftit, ndalon vetëvarësinë dhe ciklin dhe serializon ndryshimet mbi kërkesën prind. Shtimi rrit versionin e detyrës së varur dhe të kërkesës. Heqja e varësisë përjashtohet nga kontrata native ekzistuese.

`finish_request` kërkon versionin e kërkesës dhe përdor `ready_to_close` në kufizimin e tranzicionit. Përfundimi kërkon detyrë të detyrueshme dhe të gjitha detyrat e detyrueshme `COMPLETED`. Punët e tjera duhet të jenë terminale. Caktimi aktiv, verifikimi në pritje dhe eskalimi pa zgjidhje e ndalojnë mbylljen. Varësia e paplotësuar dhe verifikimi i refuzuar bllokojnë përfundimin e detyrës së detyrueshme. Dështimi ruan gjendjen, versionin dhe historikun origjinal të kërkesës.

## Eskalimi dhe përgjegjësia

Arsyet native janë `ASSISTANCE`, `SUPERVISOR`, `BLOCKED` dhe `REASSIGNMENT`. Pranuesi është departament aktiv i spitalit të zgjedhur. Aktori hap eskalimin si menaxher i autorizuar ose si ekzekutuesi i caktuar e ende i përshtatshëm, me lejen efektive. SQL lejon një eskalim të pazgjidhur për detyrë. Menaxheri me scope të kërkesës dhe lejen e zgjidhjes shënon anëtarësinë dhe kohën e zgjidhjes. Zgjidhja rrit versionin e detyrës dhe ruan gjendjen e saj. Dorëzimi i njoftimit, triazhi dhe afatet janë kontrata të veçanta.

## Ekzekutimi dhe përgjigjet

Zbatimi përdor `HospitalContextService.execute` dhe `ContextualOperationService` me `hospitalflow_runtime`. Lock-u dhe kontrolli native verifikojnë të drejtat aktuale, marrëdhëniet, lifecycle-in dhe versionin para efektit të ri. Scope i çelësit mbetet spitali, aktori dhe operacioni. Fingerprint-i përfshin argumentet semantike dhe versionin. Riparaqitja identike me autorizim aktual kthen efektin e ruajtur. Çelësi i përdorur me payload tjetër kthen 409. Asnjë nga komandat e reja nuk ka retry automatik. `START` ruan politikën ekzistuese të riprovimit për abort teknik të konfirmuar. Commit-i i pakonfirmuar kthen 503 `TRANSACTION_OUTCOME_UNKNOWN`. [Kontrata transaksionale](transactional-domain-services.md)

Gabimet përfshijnë 400 për DTO, filtra, cursor ose çelës të pavlefshëm, 401 për kredenciale të munguar, 403 për anëtarësi ose leje dhe 404 për burim jashtë kontekstit ose paraardhës jashtë kërkesës. Konfliktet 409 dallojnë versionin, çelësin dhe gjendjen. Diagnostika e SQL përdoret për klasifikim të brendshëm. `LIMIT limit+1` vendos kufirin në PostgreSQL. Radha renditet `created_at DESC, id DESC` me parazgjedhje 20 dhe maksimum 100. SQL serializon timestamp-et në UTC me milisekonda. Cursor-i është i nënshkruar dhe lidhet me spitalin, aktorin, anëtarësinë, renditjen, koleksionin dhe filtrin e kërkesës. [Përgjigjet dhe faqosja](api-response-pagination-contracts.md)

Trigger-at ruajnë auditin për çdo ndryshim, duke përfshirë ndryshimet vetëm të versionit. Ngjarjet semantike ruajnë edhe një rresht outbox me të njëjtin UUID. Versionimi i pastër `revision_changed` ruhet vetëm në audit. Dështimi ose rollback-u anulon ndryshimin, claim-in idempotent dhe efektet shoqëruese. Ngjarjet ruajnë lidhjen me spitalin, aktorin, kërkesën dhe burimin.

## Leximet e autorizuara P05.02.01

Migrimi 21 kishte RLS aktive, ndërsa principalit `hospitalflow_runtime` i mungonin SELECT dhe rutinat e kufizuara për `task_verifications`, `task_dependencies` dhe `task_escalations`. Provat dhanë `42501` për SELECT direkt, `false` nga RLS për detyrë të palidhur ose inekzistuese, dhe leje verifikimi të munguar për punonjësin e zakonshëm. Migrimi 22 shton vetëm rutinat e kufizuara. SELECT direkt vazhdon të kthejë `42501`. [Manifesti i grantit](database-operation-manifest.json)

| GET relativ ndaj Workflow | Lejet dhe konteksti | Projeksioni |
| --- | --- | --- |
| `/tasks/:taskId/verifications` | `workflow.task.read.assigned` dhe `workflow.task.verify`, me scope menaxhimi për kërkesën | Faqe verifikimesh me `status` opsional `PENDING`, `APPROVED`, `REJECTED` ose `VOIDED`. |
| `/verifications/:verificationId` | E njëjta qasje në detyrën që SQL gjen për evidencën | Vendimi i vetëm, kërkesa, detyra, versioni i dorëzuar kur provohet, anëtarësia e vendimmarrësit dhe datat UTC. |
| `/tasks/:taskId/dependencies` | `workflow.task.read.assigned` dhe RLS në detyrën e zgjedhur e në skajin tjetër | `direction=prerequisites` ose `dependents`, skajet e dukshme, statusi i paraardhësit dhe bllokimi i detyrës së zgjedhur. |
| `/tasks/:taskId/escalations` | `workflow.task.read.assigned` dhe një nga `workflow.task.escalate` ose `workflow.task.escalation.resolve`, me scope aktual të detyrës | Faqe me `status=OPEN` ose `RESOLVED` opsional, destinacion, atribuuim minimal të aktorëve dhe datat UTC. |
| `/escalations/:escalationId` | E njëjta qasje në detyrën që SQL gjen nga eskalimi | Eskalimi i vetëm, arsyeja, departamenti pritës dhe prova e zgjidhjes. |

`read_verifications`, `read_dependencies` dhe `read_escalations` përdorin pronarin e migrimeve dhe `SECURITY DEFINER` me `search_path = pg_catalog, pg_temp`. Hyrjet e detajeve zgjedhin vetëm një ID, me kufi 1. Hyrjet e listave pranojnë deri në 101 rreshta në SQL, për të dalluar faqen pasuese në HTTP me maksimum 100 dhe parazgjedhje 20. `created_at DESC, id DESC` përdor timestamp-in burimor. PostgreSQL serializon UTC me milisekonda para nënshkrimit të cursor-it. Cursor-i lidhet me spitalin, subjektin, anëtarësinë, koleksionin, detyrën, rendin dhe filtrat. Verifikimet dhe eskalimet përdorin envelope-in me `meta.pagination`. Grafiku kthen `data.pagination` bashkë me `data.edges` dhe gjendjen e detyrës. [Kontratat e faqosjes](api-response-pagination-contracts.md)

Verifikimi kthen `submittedTaskVersion` vetëm kur auditimi identifikon një tranzicion unik `tasks.pending_verification` në transaksionin e hapjes së evidencës për të njëjtën kërkesë dhe detyrë. Kur lidhja mungon ose është e paqartë, fusha është `null`. Evidenca e refuzimit dhe korrigjimit shfaqet si vendime të veçanta. Projeksioni përmban ID-në e anëtarësisë dhe datën e vendimit. Emrat, shënimet klinike dhe identifikuesit e pacientit përjashtohen nga skema e përgjigjes.

Për grafik, të dy llojet native janë të detyrueshme dhe kthejnë `required=true`. Gjendja e paraardhësit shfaqet vetëm për skajin që aktori mund ta lexojë në të dyja anët. `blockedForStart` dhe `blockedForFinish` delegohen te `blocked` për detyrën e zgjedhur dhe përfaqësojnë vetëm efektin e varësive. Identiteti, gjendja dhe numri i skajeve të fshehura mbeten jashtë projeksionit. Heqja e një skaji mbetet jashtë kontratës native.

Për eskalime, id-të e anëtarësive identifikojnë hapësin dhe zgjidhësin e regjistruar. Departamenti pritës i ruajtur përshkruan destinacionin. Qasja vjen nga konteksti aktual i detyrës dhe leja efektive. Caktimi i përfunduar, revokimi dhe identifikuesi i ditur i një eskalimi nuk japin autoritet të pavarur.

Backend-i përdor transaksionin `ReadCommitted` të `ContextualOperationService.execute`. SQL merr kyçjet IAM përmes `own_active_hospital_memberships` dhe `FOR SHARE` mbi kërkesën prind. Matja e qasjes përsëritet pas pritjes së kyçjes dhe në query-n e projeksionit. Transaksionet me snapshot të fiksuar refuzohen me `40001` për këto rutina. Transaksioni vetëm-lexim nuk mund të marrë kontekstin e kyçur të IAM. Qasja e mohuar për një burim përdor 404, leja ose anëtarësia e munguar përdor 403 dhe cursor-i i pavlefshëm 400. [Kyçjet dhe konteksti](hospital-transaction-context.md) · [Snapshot-et e funksioneve PostgreSQL 18](https://www.postgresql.org/docs/18/xfunc-volatility.html)

Zbulimi dinamik i kategorive mbetet i shtyrë. Kontratat e miratuara lokale të krijimit përcaktojnë `CLEANING` dhe `PATIENT_ASSISTANCE`. Regjistri i veçantë i kërkesave origjinale dhe një kontratë e miratuar e zbulimit të kategorive mbeten të padisponueshme. `request_categories` ruan të njëjtat grante dhe SELECT direkt dha `42501` edhe pas korrigjimit. [Pranimi i konsoliduar](shared-workflow-backend-acceptance.md)

## Ndarja e domeneve

SELECT direkt mbetet i kufizuar sipas RLS dhe grantit të tabelës. Wrapper-at e leximit përdorin evaluatorët ekzistues të kontekstit për të ruajtur ndarjen e burimit. [RLS në PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

Rutinat e leximit mbajnë të ndara të dhënat operative të Workflow nga evidenca pronare e domeneve.

Për Hygiene, Transport, Equipment, Laboratory, Radiology, Pharmacy dhe Nutrition, wrapper-at autoritativë refuzojnë komandat gjenerike për punë të menaxhuar nga domeni. Clinical Coordination ruan trigger-at e rishikimit, sqarimit, konfirmimit dhe follow-up-it. Ambulance dhe Emergency ruajnë kontratat e misionit, dorëzimit dhe transferimit të përgjegjësisë. Integrimi i modulit përdor rutinën që zotëron evidencën për pastrim të shtratit, mirëmbajtje, publikim rezultati, inventar ose transferim. [Kufijtë e kontratave SQL](backend-database-contracts.md)

## Dorëzimi për P06–P14

1. Identifiko rastin e përdorimit të miratuar dhe pronarin e lifecycle-it. Përdor kontratën gjenerike për punën e zakonshme. Për punën e specializuar, kërko endpoint të domenit që thërret rutinën e vet dhe ripërdor objektet Workflow të lidhura.
2. Derivo aktorin nga Bearer dhe tenant-in nga `X-Hospital-Id`. Lexo versionin për burimin e dokumentuar, dërgo të njëjtin çelës dhe të njëjtat argumente për riparaqitje dhe rifresko autorizimin e gjendjen pas 409.
3. Lidh kërkesën, detyrën, caktimin dhe evidencën native me ID-të e tyre. Përdor komanda të ndara për pranimin, ekzekutimin, vendimin e verifikimit, zgjidhjen e eskalimit dhe mbylljen. Ruaj `meta.requestId` për korrelacion, me detaje private vetëm në projeksionet e autorizuara.
4. Për një hap të përbërë, përdor një transaksion me `withinTransaction`, leje për secilin hap dhe një provë rollback-u. Për listën përdor RLS dhe cursor të lidhur me scope-in. Përdor vetëm projeksionin e dokumentuar për rolin e autorizuar. Për përdoruesin Patient, verifiko lidhjen e vet dhe episodin aktiv për `PATIENT_ASSISTANCE`. Shfaq kërkesat vetjake përmes `GET /requests?scope=mine`. Për caktimet, vendimet e verifikimit dhe eskalimet, ruaj autorizimin e stafit në API-të përkatëse. [Checklist e integrimit](domain-api-implementation-guide.md)

| Paketat | Kontratat që duhen ripërdorur |
| --- | --- |
| P06 Patient | Identiteti i lidhur, vetëqasja e pacientit dhe episodi aktiv nga Care, me `PATIENT_ASSISTANCE` vetëm në scope-in e miratuar. |
| P07–P08 Nurse dhe Doctor | Konteksti i ekipit Care, detyrat e caktuara, delegimi dhe rishikimi përmes Clinical Coordination. Pranimi klinik përdor provën dhe revizionin nga domeni. |
| P09 Appointment | Rezervimi, orari dhe lifecycle-i mbeten në rutinat Appointment. Detyra operative mund të lidhet me kërkesën e autorizuar. |
| P10 Cleaning | Përdor rutinat Hygiene për checklistën, përsëritjen, provën e pastrimit dhe rikthimin e autorizuar. MVP-ja vazhdon sipas kontratës historike. |
| P11–P13 Ambulance dhe Emergency | Mbaj misionin, aksesin e përkohshëm, dispeçerinë dhe dorëzimin në funksionet përkatëse. Workflow lidh detyrat mbështetëse të autorizuara. |
| P14 Shërbimet mbështetëse | Përdor rutinat pronare të Transport, Equipment, Laboratory, Radiology, Pharmacy dhe Nutrition për evidencë, rezervime, disponueshmëri dhe vendimet e domenit. |

[Fushat e integrimit P02.12](database-integration.md)
