# Engineering Package 02.05 — Motori i përbashkët i workflow-t

## Burimet, kufiri dhe pronësia

`HARTA.md`, `MODELI.md` dhe `BISEDAT.md` dokumentojnë regjistrimin dhe leximin e kërkesave të pastrimit. Kërkesat e P02.05 përcaktojnë funksionet e përbashkëta. Në repo nuk u gjetën kontrata të miratuara për transport, ambulancë, dorëzim pacienti, përgjigje mjeku ose aktivizim ekipi emergjent. Ato kanë lifecycle të veçantë në paketat e tyre.

`hospitalflow_workflow` zotëron kategoritë, kërkesat, detyrat, caktimet, ngjarjet dhe outbox-in. `hospitalflow_iam` mbetet autoriteti i roleve dhe lejeve. `hospitalflow_care` mbetet autoriteti i lidhjes me pacientin, episodit dhe ekipit të kujdesit. `hospitalflow_org` zotëron vendndodhjet. Prisma Migrate përdor historikun e vetëm në `hospitalflow_meta`. Tabela legacy `public.kerkesat_pastrimit` vazhdon të përdoret nga MVP-ja.

Supozimet e implementimit janë një caktim aktiv për detyrë, një eskalim i hapur për detyrë dhe varësi vetëm brenda kërkesës. Seed-i përfshin `CLEANING` me dhomë të detyrueshme dhe kontekst pacienti të ndaluar. `PATIENT_ASSISTANCE` është bazë teknike e P02.05 me pacient dhe episod aktiv ose të regjistruar të detyrueshëm. Kategoria nuk aktivizon përgjigje klinike. Kur ofrohet dhomë për kërkesë me pacient, ajo duhet të jetë vendndodhja aktuale e episodit. Nuk ruhet tekst klinik i lirë. Kodi i detyrës, arsyeja e eskalimit dhe destinacioni mbulojnë metadata minimale. Konfigurimi i kategorisë dhe kërkesa bazë e verifikimit ndryshojnë me migrim të rishikuar. Detyra mund të kërkojë verifikim pavarësisht parazgjedhjes së kategorisë.

## Fjalori i të dhënave

Kolonat janë të detyrueshme përveç `?`. PK-të UUID gjenerohen në PostgreSQL, përveç çelësit të outbox-it që ripërdor ID-në e ngjarjes dhe çelësit kompozit të idempotencës. Koha është `timestamptz(3)`. Versioni është `integer`, fillon në 0 dhe rritet një herë për çdo ndryshim përkatës.

| Tabela | Kolonat dhe kufizimet |
| --- | --- |
| `request_categories` | `id uuid PK`, `code varchar(32) UNIQUE`, `name varchar(100)`, `context_kind` enum OPERATIONAL/PATIENT, `active boolean`, `requires_verification boolean`. Kodi është kanonik dhe emri jo bosh. |
| `service_requests` | `id uuid PK`, `hospital_id uuid`, `category_id uuid`, `originator_membership_id uuid`, `patient_id? uuid`, `encounter_id? uuid`, departament burimi/destinacioni dhe dhomë opsionale UUID, `priority`, `status`, `version`, `created_at`, `updated_at`. FK-të kompozite mbrojnë anëtarësinë, organizimin dhe pacientin. Çifti pacient/episod vendoset bashkë. FK `(hospital_id,patient_id,encounter_id)` kërkon episodin e pacientit nga i njëjti spital. |
| `tasks` | `id uuid PK`, `hospital_id`, `request_id`, `code varchar(32)`, `department_id? uuid`, `required boolean`, `requires_verification boolean`, `priority`, `status`, `version`, `created_at`, `updated_at`. Kodi është unik brenda kërkesës. FK-të kompozite lidhin kërkesën dhe departamentin. |
| `task_assignments` | `id uuid PK`, `hospital_id`, `task_id`, `staff_id`, `status`, `created_at`, `ended_at?`. FK-të kompozite mbrojnë tenant-in. Një indeks unik i pjesshëm mbron caktimin aktiv. |
| `task_dependencies` | `id uuid PK`, `hospital_id`, `request_id`, `task_id`, `predecessor_id`, `kind` enum FINISH_TO_START/FINISH_TO_FINISH, `created_at`. FK-të me tre kolona kërkojnë të njëjtën kërkesë. Çifti unik ndalon dublikimin dhe CHECK ndalon vetëvarësinë. |
| `task_verifications` | `id uuid PK`, `hospital_id`, `task_id`, `submitted_by_staff_id`, `decided_by_membership_id?`, `status`, `created_at`, `decided_at?`. Një provë në pritje për detyrë dhe një vendim i pandryshueshëm për çdo provë. |
| `task_escalations` | `id uuid PK`, `hospital_id`, `task_id`, `destination_department_id`, `opened_by_membership_id`, `resolved_by_membership_id?`, `reason`, `created_at`, `resolved_at?`. FK-të kompozite verifikojnë përgjegjësinë. Një eskalim i hapur për detyrë. |
| `workflow_events` | `id uuid PK`, `hospital_id`, `request_id`, `resource_id uuid`, `actor_auth_user_id? uuid`, `event_type varchar(48)`, `details jsonb`, `created_at`. FK kompozit te kërkesa dhe indeks kronologjik sipas kërkesës. |
| `outbox` | `event_id uuid PK`, `hospital_id`, `event_type varchar(48)`, `schema_version integer = 1`, `payload jsonb`, `created_at`, `published_at?`. FK kompozit te ngjarja, indeks vetëm për ngjarjet në pritje. |
| `idempotency` | `hospital_id`, `actor_auth_user_id`, `operation varchar(32)`, `key uuid`, `payload_hash bytea` 32 byte, `result_id? uuid`, `created_at`. PK `(hospital_id,actor_auth_user_id,operation,key)` dhe FK te spitali. |

FK-të përdorin `ON DELETE RESTRICT ON UPDATE RESTRICT`. Dy çelësat kompozitë të detyrës mbrojnë referencat tenant/task dhe grafikun tenant/kërkesë/task. Indekset e zakonshme mbulojnë referencat dhe historikun sipas kërkesës. Shih SQL-në për tipat, FK-të, indekset dhe CHECK-et e plota. [Migrimi SQL](../../backend/prisma/migrations/20261130150000_create_shared_workflow/migration.sql) · [Modeli Prisma](../../backend/prisma/schema.prisma)

~~~mermaid
erDiagram
    HOSPITALS ||--o{ SERVICE_REQUESTS : "zotëron"
    REQUEST_CATEGORIES ||--o{ SERVICE_REQUESTS : "klasifikon"
    HOSPITAL_MEMBERSHIPS ||--o{ SERVICE_REQUESTS : "nis"
    ENCOUNTERS o|--o{ SERVICE_REQUESTS : "kontekst"
    SERVICE_REQUESTS ||--o{ TASKS : "përmban"
    TASKS ||--o{ TASK_ASSIGNMENTS : "historik"
    STAFF ||--o{ TASK_ASSIGNMENTS : "merr"
    TASKS ||--o{ TASK_DEPENDENCIES : "varet nga"
    TASKS ||--o{ TASK_VERIFICATIONS : "prova"
    TASKS ||--o{ TASK_ESCALATIONS : "eskalon"
    DEPARTMENTS ||--o{ TASK_ESCALATIONS : "destinacion"
    SERVICE_REQUESTS ||--o{ WORKFLOW_EVENTS : "audit"
    WORKFLOW_EVENTS ||--o| OUTBOX : "publikim i ardhshëm"
~~~

## Lifecycle dhe tranzicionet

Kërkesa `OPEN` mund të bëhet `COMPLETED` ose `CANCELLED`. Aktiviteti i detyrave nuk ndryshon automatikisht statusin prind. Përfundimi kërkon së paku një detyrë të detyrueshme, përfundimin e të gjitha detyrave të detyrueshme, status terminal për çdo detyrë opsionale, zero verifikime në pritje, zero eskalime të hapura dhe zero caktime aktive. Anulimi kërkon mbylljen e shprehur të detyrave. Statuset terminale janë të mbrojtura. Rihapja pret kërkesa të miratuara.

| Komanda | Gjendja e lejuar dhe efekti | Autori |
| --- | --- | --- |
| Krijo detyrë | Kërkesë OPEN me version aktual → detyrë PENDING. Rrit versionin e kërkesës. | Menaxher me task.create në kontekst. |
| Cakto ose ricakto | PENDING → ASSIGNED. Ricaktimi nga ASSIGNED, ACCEPTED ose IN_PROGRESS mbyll caktimin e vjetër REVOKED dhe hap një ofertë tjetër. | Menaxher me task.assign ose task.reassign. |
| Përgjigju ofertës | ASSIGNED → ACCEPTED kur pranohet. Refuzimi kthen detyrën në PENDING dhe regjistron caktimin REJECTED. | Vetëm personeli i caktuar, me lejen dhe eligibility aktuale. |
| Fillo | ACCEPTED → IN_PROGRESS kur varësitë FINISH_TO_START kanë përfunduar. | I caktuari aktiv me task.execute. |
| Dorëzo për verifikim | IN_PROGRESS → PENDING_VERIFICATION kur detyra kërkon verifikim dhe parakushtet e përfundimit janë plotësuar. Krijon provë të re. | I caktuari aktiv me task.execute. |
| Vendos për verifikimin | PENDING_VERIFICATION → VERIFIED me APPROVED, ose IN_PROGRESS me REJECTED. Vetëverifikimi refuzohet. | Menaxher me task.verify dhe aktor i ndryshëm nga dorëzuesi. |
| Përfundo detyrën | VERIFIED → COMPLETED. Detyra pa verifikim kalon nga IN_PROGRESS në COMPLETED. Kërkon varësi të plotësuara dhe zero eskalime të hapura. Caktimi mbyllet FINISHED. | I caktuari aktiv me task.execute. |
| Anulo detyrën | Gjendje joterminale → CANCELLED, pasi mbyllen eskalimet. Caktimi revokohet dhe verifikimi në pritje regjistrohet VOIDED. | Menaxher me task.cancel. |
| Ndrysho prioritetin | Për kërkesë OPEN ose detyrë joterminale. Ruhet vlera e vjetër dhe e re. Rritet versioni nëse vlera ndryshon. | Menaxher me lejen përkatëse të prioritetit. |
| Eskalo ose zgjidh | Regjistron arsye të kontrolluar, departament aktiv të të njëjtit spital dhe aktorin. Nuk ndryshon caktimet. Zgjidhja mbyll vetëm eskalimin. | Menaxher ose i caktuar me task.escalate. Zgjidhja kërkon task.escalation.resolve. |

Çdo tranzicion i vlefshëm shkruan audit në të njëjtin transaksion. Dështimi rikthen gjithë shkrimin. Versioni i vjetër kthen SQLSTATE `40001`. E njëjta përgjigje me çelësin e njëjtë mund të rikthehet pas rivlerësimit të autorizimit. Prioritetet `LOW`, `NORMAL`, `HIGH` dhe `URGENT` janë operacionale. Për kërkesat me pacient, mbyllja e episodit mbyll kontekstin e menaxhimit klinik. Rikuperimi i punës së papërfunduar pas mbylljes kërkon workflow të miratuar.

## Grafiku, kyçjet dhe idempotenca

Grafiku është drejtimor, brenda një kërkese. Të dy llojet e varësisë janë të detyrueshme për përfundim. Vetëm FINISH_TO_START bllokon fillimin. Një paraardhës në CANCELLED nuk e përmbush varësinë. Shtimi lejohet para fillimit të detyrës. Trigger-i shkruan versionin e prindit dhe kontrollon ciklet me CTE recursive. Kyçi në prind serializon ndryshimet konkurruese të grafikut, krijimin e detyrave dhe përfundimin e prindit. Më pas funksionet kontrollojnë versionin e entitetit dhe bëjnë shkrimet e lidhura. Indekset e pjesshme mbrojnë caktimin, eskalimin dhe verifikimin aktiv. Snapshot-et e vjetra ose konfliktet marrin gabim. Konsumatori pasues duhet të rilexojë versionin para një qëllimi të ri dhe të përdorë riprovime të kufizuara. [Kyçjet PostgreSQL](https://www.postgresql.org/docs/18/explicit-locking.html) · [CTE recursive](https://www.postgresql.org/docs/18/queries-with.html)

Çelësi UUID i idempotencës ka scope aktor, spital dhe operacion. SHA-256 ruan vetëm hash-in e parametrave kanonikë, duke përfshirë versionin e pritshëm. Unique dhe kyçja e rreshtit lejojnë vetëm një rezultat. Hash tjetër me të njëjtin çelës kthen konflikt. Autorizimi rivlerësohet para kthimit të rezultatit dhe rollback-u heq çelësin. Kufiri fillestar i mbajtjes për një ambient të ardhshëm është të paktën 30 ditë dhe kurrë më i shkurtër se dritarja e riprovimit. Kjo paketë nuk ekzekuton pastrim. Pastrimi kërkon rol të dedikuar dhe ruan auditin në mënyrë të pavarur.

## Lejet, RLS dhe auditimi

Paketa shton 19 leje dhe 85 hartëzime. Roli i detyrës nuk jep qasje në pacient. Për kërkesë me pacient, menaxhimi kontrollon ekipin aktiv për episodin e saktë. Pranuesi klinik duhet të jetë personel infermieror aktiv në ekip. Për pastrim, menaxhimi kufizohet te administratori i spitalit ose mbikëqyrësi i pastrimit dhe ekzekutimi te personeli aktiv CLEANER. Kur detyra cakton departament, ekzekutuesi kërkon caktim aktiv në atë departament dhe në një repart aktiv kur specifikohet. Kjo nuk jep autorizim klinik të përgjithshëm sipas departamentit. Autorët e kërkesave lexojnë të vetat vetëm me leje dhe kontekst të vlefshëm. Pacientët e lidhur lexojnë kërkesat e veta; qasja e stafit të kujdesit kërkon lejet përkatëse.

| Leja | Rolet e seed-it |
| --- | --- |
| `workflow.request.create` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE`, `CLEANER`, `NURSE`, `PATIENT` |
| `workflow.request.read.self` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE`, `CLEANER`, `NURSE`, `PATIENT` |
| `workflow.request.read.assigned` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE`, `CLEANER`, `NURSE` |
| `workflow.task.read.assigned` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE`, `CLEANER`, `NURSE` |
| `workflow.task.escalate` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE`, `CLEANER`, `NURSE` |
| `workflow.request.cancel` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.request.complete` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.request.priority.manage` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.create` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.assign` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.reassign` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.cancel` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.priority.manage` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.dependency.manage` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.verify` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.escalation.resolve` | `HOSPITAL_ADMIN`, `CLEANING_SUPERVISOR`, `DOCTOR`, `HEAD_NURSE` |
| `workflow.task.accept` | `CLEANER`, `NURSE`, `HEAD_NURSE` |
| `workflow.task.reject` | `CLEANER`, `NURSE`, `HEAD_NURSE` |
| `workflow.task.execute` | `CLEANER`, `NURSE`, `HEAD_NURSE` |

| Tabela ose autoriteti | Qasja |
| --- | --- |
| Kërkesa, detyra, caktime | Runtime SELECT nën RLS për autorin, menaxherin e autorizuar ose të caktuarin sipas rregullit të tabelës. |
| Kategori, varësi, verifikime, eskalime, audit, outbox, idempotencë | RLS aktiv dhe pa grante direkte runtime. Rezultatet e operacioneve kthehen nga funksionet përkatëse. |
| Shkrimet runtime | EXECUTE vetëm te komandat dhe evaluatorët e lejuar. Politikat restriktive me WITH CHECK ndalojnë DML edhe në rast granti të gabuar. |
| `anon`, `authenticated`, `PUBLIC` dhe login-i i sinkronizimit | Pa qasje në skemën workflow. |
| Migratori | Pronari i objekteve dhe historikut. Mbikëqyr mirëmbajtjen dhe rikuperimin. |

Backend-i përdor `DatabaseService.transactionAs` me identitet të verifikuar. Konteksti është lokal për transaksionin dhe GUC nuk vërteton një token. Funksionet SECURITY DEFINER kualifikojnë objektet, kanë search_path të sigurt dhe ekzekutim të kufizuar. Trigger-at ruajnë ngjarje append-only me aktor, resurs, spital, status dhe prioritet para/pas, aksion dhe identifikues transaksioni. Outbox-i i lidh ngjarjet semantike me të njëjtën UUID, tip të kontrolluar nga trigger-i, schema version 1 dhe payload vetëm me ID të kërkesës dhe resursit. Rritja teknike e versionit ruhet në audit pa gjeneruar një njoftim të ri. `published_at` mbetet NULL. Publikuesi i ardhshëm kërkon rol të veçantë, marrje të kontrolluar të rreshtave, riprovim me vonesa të kufizuara dhe konsumator idempotent sipas ID-së së ngjarjes. Renditja për agregat duhet të bazohet në tranzicionet dhe versionet e entitetit. Publikimi dhe njoftimet nuk ekzekutohen në këtë paketë. Aktivizimi i shkrimit të statusit të dorëzimit kërkon migrim dhe privilegje të rishikuara.

## Gjurmueshmëria dhe backlog-u

| Kërkesa | Evidenca |
| --- | --- |
| Regjistrim dhe caktim | Kategori, tenant, kontekst pacienti, caktim, pranim, refuzim dhe histori ricaktimi. |
| Kontrolli i rrjedhës | Tranzicione, versione, varësi direkte/indirekte dhe konkurruese, prioritet, eskalim, verifikim dhe përfundim prind. |
| Qasje dhe rollback | Role jo-pronare, tenant i huaj, profil/anëtarësi joaktive, pacient i lidhur dhe stafi operativ, rollback i të dhënave, auditit dhe outbox-it. |
| Migrimi dhe konkurrenca | Instalimi nga zero, përditësimi nga P02.04, ripërsëritja, historiku i IAM/Org/Care, çelësat e riprovimit dhe izolimi i identitetit. |

Kontratat e ardhshme janë Patient-to-Nurse për kërkesat e pacientit dhe radhën infermierore me kontekst; Nurse-to-Doctor për eskalim dhe përgjigje të kontrolluar në P02.06; Doctor-to-Nurse për punën operative pas vendimit klinik; Cleaning për migrim të veçantë të rrjedhës legacy; Internal Transport për nisje/destinacion të miratuar; Ambulance Management për integrim sipas lifecycle-it të misionit; Emergency Dispatch Connect për lidhje me rastin dhe dispeçerin; Emergency Team Connect për aktivizim dhe konfirmim të veçantë. Këto kontrata nuk paraqesin funksione të zbatuara.

Verifikimi real i pacientit, kontaktet, kontaktet emergjente dhe pajtimi i rekordeve mbeten në backlog-un Patient Management. Specializimet dhe licencat mbeten te Staff/Doctor Management. Autorizimi klinik sipas departamentit dhe integrimi real me Supabase mbeten te paketat e sigurisë dhe integrimit. Caktimi i saktë i numrave të paketave për këto kërkesa pret roadmap-in e miratuar. Rekomandimi pasues i dokumentuar është P02.06 për Nurse-to-Doctor.



## Rezultatet e verifikimit

| Komanda | Rezultati | Kodi |
| --- | --- | --- |
| `npm.cmd run build`, `npm.cmd run lint` | Passed | 0 |
| `npm.cmd run test`, `npm.cmd run test:e2e` | 20/20 unitare dhe 5/5 E2E | 0 |
| `npm.cmd run test:db` me PostgreSQL 18 | 23/23 bazë, 40/40 IAM, 31/31 Org, 19/19 Care dhe 15/15 Workflow | 0 |
| `prisma migrate deploy` brenda fixture-it | Pesë migrime nga zero, kalim nga P02.04 dhe ripërsëritje | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Përputhje në strukturën që modelon Prisma | 0 |
| Katalogu PostgreSQL dhe skenarët runtime | RLS, pronësi, indekse të pjesshme, FK, integritet, konkurrencë dhe rollback | 0 |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | Passed | 0 |
| `npx.cmd tsc --noEmit --incremental false` në backend, `npx.cmd tsc --noEmit` në mobile | Passed | 0 |
| `npm.cmd run prepare:runtime`, `npm.cmd ci --omit=dev` në artifakt | Passed. U verifikuan importet e Nest dhe Prisma. | 0 |
| `npm.cmd audit`, `npm.cmd audit --omit=dev` | Zero gjetje | 0 |
| `git diff --check`, `git status` | Passed | 0 |

Ekzekutimi fillestar kaloi 127/127 teste databaze. Pas forcimit të kontrollit terminal dhe shtimit të provës RLS me grant të përkohshëm, 38 teste kaluan dhe 90 u anashkaluan në ekzekutimin ku tri nisje të fixture-ve tejkaluan kufirin 90-sekondësh. Komanda ktheu 1. Konfigurimi tani nis maksimumi tri suite njëkohësisht dhe u jep 150 sekonda hook-eve. Pa ndryshuar rregullat e sigurisë ose pritjet e testeve, ekzekutimi përfundimtar kaloi 128/128 teste databaze dhe 153/153 gjithsej.

Provat në PostgreSQL real të izoluar ruajtën përmbajtjen e Hospital, IAM, Org dhe Care dhe katër checksum-et. Idempotenca konkurrese ktheu një ID. Pranimi, caktimi, ricaktimi, anulimi, përfundimi dhe grafiku konkurres dhanë vetëm rezultatet konsistente. Rollback-u hoqi kërkesën, çelësin dhe ngjarjet, ndërsa outbox-i i një operacioni të suksesshëm mbeti në pritje. Artifakti runtime u verifikua në instalim të veçantë lokal. Integrimi me Supabase reale, publikimi i outbox-it dhe rrjedhat e prodhimit mbeten Not Tested në këtë paketë.
