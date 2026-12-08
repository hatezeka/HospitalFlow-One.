# P02.11 — Komunikimi, njoftimet dhe auditi

## Fushëveprimi dhe burimi autoritativ

P02.11 shton skemën `hospitalflow_communication` në PostgreSQL 18 dhe modelet përkatëse në Prisma 7.10.1. Paketa jep kontrata SQL për aplikacionin dhe për një worker të dedikuar. Aktivizimi i politikave dhe i worker-it kërkon konfigurim të shprehur për çdo spital. Migrimi nuk aktivizon politika dërgimi dhe nuk cakton afate klinike.

Transaksioni i domenit shkruan veprimin dhe, aty ku prodhuesi ekzistues e mbështet, provën në `hospitalflow_workflow.workflow_events` dhe rreshtin në `hospitalflow_workflow.outbox`. Rreshti i outbox-it ka të njëjtin identifikues të ngjarjes dhe ruan versionin e kontratës së prodhuesit. `materialize_event` merr atë identifikues dhe spitalin e burimit nga shërbimi i autorizuar, verifikon lidhjet në domen dhe fikson rezultatin e vlerësimit. Një materializim i suksesshëm ruan njoftimin, marrësit dhe punët e dorëzimit në të njëjtin transaksion. `published_at` mbetet përgjegjësi e publikuesit të outbox-it.

Veprimet e paketës shkruajnë gjurmën e tyre në auditin ekzistues Workflow me prefikset `communication.request.` dhe `communication.audit.`. Këto prova nuk krijojnë rresht në outbox. IAM, Organization, Care dhe historikët e specializuar ruajnë autoritetin mbi provat e tyre. Prisma nuk modelon funksionet, RLS, trigger-at dhe indekset e pjesshme. Definicioni i tyre është në migrimin e versionuar. [Migrimi dhe kontratat SQL](../../backend/prisma/migrations/20261204130000_create_communication_foundation/migration.sql).

```mermaid
erDiagram
    WORKFLOW_EVENT ||--o| OUTBOX : publikon
    OUTBOX ||--o| EVENT_RESOLUTION : vleresohet
    EVENT_CONTRACT ||--o{ POLICY : kufizon
    POLICY ||--o{ POLICY_REVISION : versionohet
    MESSAGE_TEMPLATE ||--o{ POLICY_REVISION : furnizon
    POLICY_REVISION ||--o{ POLICY_CHANNEL : percakton
    POLICY_REVISION o|--o{ EVENT_RESOLUTION : zbatohet
    EVENT_RESOLUTION ||--o| NOTIFICATION : krijon
    NOTIFICATION ||--|{ RECIPIENT : ka
    HOSPITAL_MEMBERSHIP ||--o{ RECIPIENT : zoteron
    HOSPITAL_MEMBERSHIP ||--o{ PREFERENCE : konfiguron
    HOSPITAL_MEMBERSHIP ||--o{ CHANNEL_ENDPOINT : regjistron
    HOSPITAL ||--o| WORKER_HOSPITAL : lejon
    RECIPIENT ||--o{ DELIVERY_JOB : radhit
    CHANNEL_ENDPOINT ||--o{ DELIVERY_JOB : adresohet
    DELIVERY_JOB ||--o{ DELIVERY_EVIDENCE : dokumentohet
    CLAIM_BATCH o|--o{ DELIVERY_EVIDENCE : grupon
    RECIPIENT ||--o| ESCALATION : eskalon
    RECIPIENT o|--o{ ESCALATION : lidh_marresein_alternativ
    WORKFLOW_REQUEST ||--o| THREAD : kontekstualizon
    THREAD ||--|{ THREAD_PARTICIPANT : perfshin
    CARE_TEAM_ASSIGNMENT ||--o{ THREAD_PARTICIPANT : autorizon
    THREAD_PARTICIPANT ||--o{ MESSAGE : dergon
    MESSAGE ||--o{ MESSAGE_RECEIPT : konfirmohet
    THREAD_PARTICIPANT ||--o{ MESSAGE_RECEIPT : konfirmon
    HOSPITAL_MEMBERSHIP ||--o{ AUDIT_GRANT : delegohet
    HOSPITAL ||--o{ RETENTION_POLICY : versionon
```

## Kontratat, politikat dhe marrësit

`event_contracts` ka identitet logjik `(event_type,schema_version)` dhe përshkruan burimin, agregatin, kategorinë, strategjinë dhe ndjeshmërinë. Versioni aktual i outbox-it është **1**. Emrat dhe formatet historike ruhen. Migrimi regjistron tetë kontrata me strategji të zbatueshme dhe tri kontrata vetëm për gjurmim. Pronari mund të zgjerojë regjistrin me kontrata vetëm për audit përmes `register_audit_contract`. Strategjitë e reja që mund të shkaktojnë dorëzim kërkojnë implementim të shqyrtuar.

| Kontrata v1 | Agregati dhe payload-i i kontrolluar | Marrësi i mundshëm | Kategoria dhe ndjeshmëria |
| --- | --- | --- | --- |
| `task_assignments.created` | `resourceId` i caktimit dhe `requestId` i kërkesës operative | Punonjësi i caktuar që mund të ekzekutojë detyrën pa kontekst pacienti | `WORKFLOW`, operative |
| `service_requests.created` | `resourceId=requestId`, kategori `PATIENT_ASSISTANCE` | Vetëm krijuesi pacient me llogari të lidhur dhe identitet pacienti të verifikuar | `WORKFLOW`, e mbrojtur |
| `laboratory.result.released` dhe `laboratory.result.important_notice` | Publikimi dhe kërkesa në outbox. Versioni `versionId` vjen nga auditi autoritativ i Lab. | Mjeku ose infermieri aktiv në episod dhe me lejen e leximit të rezultatit të publikuar | `CLINICAL`, e mbrojtur |
| `radiology.report.released` dhe `radiology.report.important_notice` | Publikimi, kërkesa dhe versioni i saktë radiologjik me `versionId` | Mjeku ose infermieri aktiv në episod dhe me lejen e leximit të raportit të publikuar | `CLINICAL`, e mbrojtur |
| `nutrition.request.context_changed` | Identiteti i kërkesës Nutrition në të njëjtin episod | Ekipi aktiv i kujdesit me lejen e leximit të kërkesës Nutrition | `CLINICAL`, e mbrojtur |
| `emergency.communication.recorded` | `resourceId` i mesazhit autoritativ drejtuar `RECEIVING` | Anëtarët që kanë pranuar caktimin aktiv për grant-in aktual, me rol, departament dhe leje për komunikim | `EMERGENCY`, e mbrojtur, vetëm `IN_APP` |
| `emergency.communication.available`, `emergency.incoming.offered`, `pharmacy.inventory.batch_restricted` | Njoftimi historik i disponueshmërisë, oferta ekzistuese ose kufizimi i lotit | Strategji `AUDIT_ONLY` | E mbrojtur, pa dërgim |

Spitali zotëron një politikë për çdo kontratë të aktivizueshme. Një rishikim përcakton template-in, prioritetin, kanalet, detyrimin për konfirmim, afatin kur konfigurohet, strategjinë e eskalimit dhe kufijtë e retry-ve. Publikimi kërkon versionin aktual. Rishikimet dhe kanalet historike mbeten të pandryshueshme. `IN_APP` përfshihet në çdo politikë aktive. Prioritetet `LOW`, `NORMAL` dhe `HIGH` janë operative. `CRITICAL` lejohet vetëm për sinjalin njerëzor të rëndësisë në kontratat përkatëse të Laboratory dhe Radiology dhe kontrollohet kundrejt provës së publikimit. Nuk përcaktohen pragje laboratorike, interpretime imazherie ose rregulla triazhimi.

Kandidati duhet të ketë profil dhe anëtarësi aktive, spital aktiv dhe leje efektive. Strategjia kontrollon marrëdhënien konkrete me kërkesën, caktimin, episodin ose grant-in. Materializimi zgjidh kandidatët me rend të përcaktuar dhe deduplikon sipas anëtarësisë. `UNSUPPORTED`, `NO_POLICY`, `INVALID_CONTEXT`, `NO_RECIPIENT`, `SUPPRESSED` dhe `MATERIALIZED` mbeten të dallueshme për operacionet. Rivlerësimi i të njëjtës ngjarje pas commit-it kthen rezultatin e fiksuar. Vendosja e një politike të re nuk shpërndan ngjarjet historike të refuzuara më parë.

Për Emergjencën programi merr vendimin nga mesazhi i P02.09, misioni aktiv, destinacioni i fundit, granti i pranuar dhe ekipi i pranuar. Ruhet referenca e njëjtë e mesazhit. Çdo lexim i mbrojtur e rikontrollon grant-in. Projeksioni pritës kufizohet te njoftimi neutral dhe referenca e mesazhit. P02.09 vazhdon të autorizojë hapjen e mesazhit dhe mbetet burimi i konfirmimit të tij. Përmbajtja e marrë ligjërisht para revokimit qëndron jashtë kontrollit të një revokimi të mëvonshëm.

## Inbox-i, përmbajtja dhe konfirmimi

Inbox-i i anëtarësisë përdor filtrat kategori dhe prioritet, renditje zbritëse `(created_at,id)` dhe cursor me të dyja fushat. Çdo faqe pranon 1–100 rreshta. `unread_count`, `read_notification`, `mark_read`, `acknowledge` dhe `archive_notice` kontrollojnë përsëri autorizimin. `read_notification` është lexim pa ndryshim gjendjeje. Leximi, konfirmimi dhe arkivimi kanë secili kohën e vet të ruajtur. Thirrja e përsëritur kthen të njëjtën kohë. Arkivimi kërkon lexim, plotësim të konfirmimit të kërkuar dhe mbyllje të punëve ende të pazgjidhura. API-të e domenit kontrollojnë veçmas konfirmimin e rezultateve, pranimin e misionit dhe ekzekutimin e detyrave.

Template-et janë tekst i përgjithshëm i versionuar në shqip (`SQ`) ose anglisht (`EN`). Zgjidhen nga tre tipe `UPDATE_AVAILABLE`, `REVIEW_REQUESTED` dhe `ACTION_REQUIRED`. Modeli nuk pranon shprehje ose parametra klinikë. Payload-i për transport përmban vetëm `title`, `body` dhe `notificationId` me identitetin e rreshtit të marrësit. Adresa e dërgimit jepet veçmas si UUID opak i verifikuar. Titulli dhe teksti i një njoftimi të jashtëm nuk marrin emra, diagnoza, udhëzime mjekimi, vlera, alergji, gjetje ose raporte nga burimi. Referenca lidhet vetëm me API që autorizon përsëri marrësin.

Preferencat janë rishikime private për `(hospital_id,membership_id,category,channel)`. Inbox-i opsional aktivizohet sipas preferencës ose parazgjedhjes `IN_APP`. Një politikë e detyrueshme ruan njoftimin në inbox edhe pas opt-out-it opsional. Punët e jashtme kërkojnë njëkohësisht politikë, opt-in, endpoint për të njëjtën anëtarësi dhe provë të verifikimit. Heqja e endpoint-it ose e opt-in-it vlen para autorizimit të dërgimit. Ora e qetësisë dhe zgjedhja individuale e gjuhës mbeten kërkesa të hapura. Datat e API-ve serializohen në UTC.

## Punët e dorëzimit, qiraja dhe provat

| Gjendja | Kalimi i lejuar | Prova dhe sjellja |
| --- | --- | --- |
| `QUEUED` | `LEASED`, `BLOCKED` | Krijimi nga politika nuk prodhon provë dërgimi. |
| `LEASED` | Zgjatje, rimarrje me token të ri, `RETRY_WAIT`, `ACCEPTED`, `FAILED`, `EXHAUSTED`, `UNKNOWN`, `BLOCKED` | `CLAIMED` regjistron batch-in. `STARTED` jep autorizimin për fillimin e dorëzimit. Qiraja e skaduar me fillim të dokumentuar kalon në `UNKNOWN`. Pa fillim shënohet `LEASE_EXPIRED`. |
| `RETRY_WAIT` | `LEASED`, `BLOCKED` | `available_at` vjen nga `retry_seconds` i politikës. Një dështim i përkohshëm në tentativën e fundit kalon në `EXHAUSTED`. |
| `ACCEPTED` | `CONFIRMED` | Pranimi i ofruesit kërkon UUID të evidencës. Konfirmimi kërkon një provë tjetër që lidhet me atë pranim. |
| `UNKNOWN` | `RETRY_WAIT` për rikuperim të autorizuar | Kërkon versionin aktual, provë të mosdorëzimit dhe tentativa të mbetura. |
| `CONFIRMED`, `FAILED`, `EXHAUSTED`, `BLOCKED` | Terminale | Provat historike mbeten. Gjendja `BLOCKED` mund të regjistrohet para çdo tentative kur autorizimi mungon. |

`claim_jobs` zgjedh deri në 50 punë sipas kohës së gatishmërisë dhe identifikuesit. Lock-u `FOR UPDATE SKIP LOCKED` koordinon konsumatorët e radhës. Qiraja ka afat 1–300 sekonda për operacion, token UUID dhe numër tentative. I njëjti batch i regjistruar kthen vetëm qiratë e veta ende valide. `begin_submission` verifikon token-in, afatin, kontekstin, endpoint-in dhe preferencën para se të kthejë payload-in. `record_outcome` pranon vetëm gjendjet e lejuara nga një qira aktive ose rikthimin ekzakt të një rezultati të regjistruar të tentativës aktuale. Qiraja e rimarrë e zhvlerëson token-in e mëparshëm. [PostgreSQL 18 SELECT](https://www.postgresql.org/docs/18/sql-select.html), [PostgreSQL 18 explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html).

Job-i deduplikohet me `(recipient_id,channel)`. Prova deduplikohet me `(job_id,attempt,kind)` dhe ruan token-in, rolin e sesionit, klasën e gabimit dhe referencën opake të evidencës. Numri maksimal i tentativave është 1–20 dhe intervali i retry-t 1–604 800 sekonda. Një konfirmim i bazuar në evidencë ruan historikun edhe kur endpoint-i është revokuar më vonë. Dështimet e përhershme dhe shterimi mbeten terminale.

Transaksionet e shkurtra duhet të kryejnë commit përpara I/O-së së ofruesit. Worker-i i ardhshëm trajton rikthimet e outbox-it me idempotencë të brendshme. Një `STARTED` pa rezultat të sigurt kërkon rakordim dhe mund të përfshijë një dërgesë të kryer përpara humbjes së përgjigjes. Nuk provohet dorëzim i jashtëm exactly-once. Ofruesi i ardhshëm duhet të përcaktojë deduplikimin e tij dhe garancitë e provave. Revokimi pas autorizimit për dërgim kërkon trajtim në kufirin e transportit dhe nuk tërheq një payload që tashmë i është dhënë worker-it.

Eskalimi ruan një vendim për detyrimin origjinal kur afati i konfiguruar ka kaluar. Lejon vetëm politikat klinike me kujdes të lidhur dhe zgjedh një mjek aktiv të atij episodi me lejen e burimit. Një marrës ekzistues mbetet identiteti alternativ. Kur duhet një rresht i ri, ai është vetëm në inbox dhe pa detyrim të ri për konfirmim. Rezultatet `RECORDED`, `NO_FALLBACK` dhe `CONTEXT_REVOKED` nuk krijojnë cikël eskalimi. Ora e kontrollit dhe procedura e reagimit urgjent mbeten për fazën e autorizuar të shërbimit.

## Komunikimi kontekstual dhe auditimi

Një kërkesë Workflow e lidhur me pacientin dhe episodin mund të ketë një thread. Vetëm stafi i ekipit aktiv dhe me lejet e komunikimit mund të krijojë, lexojë ose shkruajë. Një mjek i autorizuar shton dhe heq pjesëmarrësit për të njëjtin episod me kontroll të versionit të thread-it. Dërguesi nxirret nga sesioni i verifikuar dhe pjesëmarrja e vlefshme. Mesazhi ka 1–1000 karaktere tekst të thjeshtë pa karaktere kontrolli. Rihyrja fillon një periudhë të re pjesëmarrjeje dhe nuk zbulon mesazhet e periudhës së mëparshme. Marrja konfirmohet shprehimisht një herë nga marrësi i autorizuar, për një mesazh të dërguar nga një pjesëmarrës tjetër. Përmbajtja nuk kopjohet në audit ose në outbox. Arkivimi, korrigjimi i përmbajtjes, skedarët dhe moderimi kërkojnë përcaktim të mëtejshëm.

| Fusha e auditit | Burimi | Autorizimi dhe kufijtë |
| --- | --- | --- |
| Operacionale | Organization dhe një listë e lejuar e Workflow | `audit.history.read`, grant aktiv i dhënë nga një anëtar tjetër, spital i njëjtë. Kur kërkohet një workflow i veçantë, ai duhet të jetë operacional dhe pa pacient të lidhur. |
| Siguria | IAM dhe një nënset veprimesh sigurie Communication në historikun Workflow | `audit.security.read`, grant i veçantë aktiv dhe spital i njëjtë. Ngjarjet me fushë platforme pa spital nuk projektohen. |
| Klinike | Care dhe Workflow, me ngjarje të lejuara për kërkesën dhe episodin | `audit.clinical.read`, caktim aktiv në ekip dhe lejet efektive të leximit për Laboratory, Radiology ose Nutrition kur zbatohen. Përmbajtja klinike lexohet vetëm te API-ja e domenit. |
| Gjurmë ndër-domenore | Ngjarja autoritative, outbox-i, kërkesa, detyra, rezultati i materializimit, njoftimet dhe punët në kontekst | `audit.trace.read` dhe një bazë aktuale autorizimi. Nënshkrimet e marrësve, endpoint-et dhe provat e ofruesit nuk projektohen për të tjerët. |

`read_audit` kthen vetëm origjinën, ID-në, llojin, objektin, identitetin e aktorit dhe kohën. Rezultati ka cursor të qëndrueshëm dhe 1–100 rreshta. `read_trace` lidh identifikuesit realë, përfshirë referencat e kufizuara të operacioneve idempotente të aktorit kur rezultati i tyre përputhet me objektin. Correlation ID dhe Causation ID projektohen vetëm kur janë të pranishme dhe të vlefshme në burim. Gjurmët administrative nuk marrin identifikues ose payload klinik vetëm për shkak të rolit administrativ. Spitalet, caktimet dhe grant-et verifikohen në lexim. Aksesi te historiku i auditit dhe gjurma e operacionit lë një provë të sanitizuar në Workflow. Projeksioni ndërspitalor i Emergjencës kthen vetëm referencën e mesazhit dhe të njoftimit për marrësin e autorizuar.

Politika e retencionit versionohet për spital dhe për `INBOX`, `DELIVERY_EVIDENCE`, `MESSAGES`, `AUDIT`, `CLINICAL_SOURCE` ose `IDEMPOTENCY`. Afati minimal 1–36 500 ditë është interval teknik i konfigurueshëm. Paketës i mungojnë afatet juridike ose klinike të miratuara. Vetëm `INBOX` ka veprim periodik SQL për arkivim të kthyeshëm në leximin e historikut. Rreshtat ruhen dhe arkivimi pret leximin, konfirmimin kur kërkohet dhe mbylljen e punëve të papërcaktuara. Gjendjet `ACCEPTED` dhe `UNKNOWN` mbajnë përgjegjësinë hapur deri në provë ose rikuperim të autorizuar. Skema nuk fshin burimet, auditin, komunikimet ose tokenët e idempotencës.

## Lejet, RLS dhe konkurrenca

| Roli IAM | Lejet e reja që merr |
| --- | --- |
| `HOSPITAL_ADMIN` | `notification.policy.read`, `notification.policy.manage`, `notification.template.manage`, `notification.worker.manage`, `notification.delivery.retry`, `notification.retention.manage`, `audit.grant.manage`, `audit.history.read`, `audit.security.read`, `audit.trace.read`. Projeksionet e deleguara kërkojnë grant në fuqi. |
| `PATIENT`, `DOCTOR`, `NURSE`, `HEAD_NURSE`, `CLEANER`, `CLEANING_SUPERVISOR`, `MAINTENANCE_STAFF`, `EMERGENCY_DOCTOR`, `EMERGENCY_NURSE` | `notification.inbox.read`, `notification.inbox.update`, `notification.acknowledge`, `notification.preference.manage`, `notification.channel.manage`, `audit.trace.read`. Pronësia dhe autorizimi i domenit zbatohen për secilën njoftim. |
| `DOCTOR`, `NURSE`, `HEAD_NURSE` | Gjithashtu `communication.thread.create`, `communication.thread.read`, `communication.message.send`, `communication.message.read`, `communication.message.acknowledge`, `audit.clinical.read`. |
| `DOCTOR` | Gjithashtu `communication.participant.manage`. |
| Role të tjera IAM dhe role platforme | Asnjë hartëzim i ri. |

| Principal PostgreSQL | Skema dhe tabelat | Funksionet |
| --- | --- | --- |
| Pronari i migrimit | Roli i pronarit për DDL. Trigger-at e historikut refuzojnë ndryshimet e paligjshme. | Përfshin regjistrimin e kontratave shtesë vetëm për audit dhe helper-at e brendshëm. |
| `hospitalflow_runtime` | `USAGE` në skemë dhe tipat e nevojshëm për thirrje. Asnjë leje direkte DML për tabelat Communication. | 30 API `SECURITY DEFINER` me identitet transaksional dhe leje IAM kontekstuale. |
| `hospitalflow_notification_worker` | `USAGE` në skemë dhe enum-in e evidencës. Asnjë leje direkte DML ose lexim i tabelave të pacientëve. | Vetëm `verify_endpoint`, `materialize_event`, `claim_jobs`, `begin_submission`, `renew_lease`, `record_outcome`, `confirm_provider_receipt`, `escalate_due`. Kontrollohet `session_user` dhe allowlist-i për spitalin. |
| `hospitalflow_identity_sync`, `anon`, `authenticated`, `PUBLIC`, role të tjera | Pa leje në skemën Communication. | Pa `EXECUTE` në kontratat e paketës. |

Të 21 tabelat kanë `ENABLE ROW LEVEL SECURITY` dhe politikë restriktive `no_direct_access` me `USING (false)` dhe `WITH CHECK (false)`. Funksionet e ekspozuara kanë `search_path = pg_catalog, pg_temp`, referenca të kualifikuara dhe lista të veçanta të `EXECUTE`. Worker-i duhet të paraprovisionohet nga administrimi i PostgreSQL si principal i dedikuar, me `NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, pa anëtarësi në rolin e aplikacionit. Aktivizimi i lidhjeve dhe shpërndarja e kredencialit janë hapa operacionalë të ardhshëm. Migrimi nuk ka nevojë për `CREATEROLE`. Thirrjet e aplikacionit kalojnë vetëm përmes transaksionit të backend-it me subjekt të verifikuar. Roli i dedikuar i worker-it nuk merr identitet të një përdoruesi nga GUC.

Materializimi dhe claim batch-et përdorin lock transaksional këshillues sipas identitetit të ngjarjes ose batch-it. Publikimi kontrollon versionin me lock te politika. Verifikimi i autorizimit merr lock të përbashkët në marrëdhëniet aktuale të IAM, Care, Workflow ose Emergjencës. Për Emergjencën, merret rendi dërgues, revizioni operativ, pritës, revizioni i pritësit dhe granti. Thread-i merr së pari kontekstin Care, pastaj kërkesën dhe variantin e lock-ut të thread-it. Shkrimet e pjesëmarrësit dhe të mesazhit serializohen me të njëjtin lock. Inbox-i mban gjendjen e marrësit me `FOR NO KEY UPDATE` në operacionet e shkrimit. Gjendja e job-it dhe evidenca ndryshojnë nën të njëjtin lock të job-it. Çdo retry i aplikacionit përdor çelësin e operacionit dhe payload-in e njëjtë. Konflikti i versionit kthehet për rilexim. [PostgreSQL 18 explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html).

### Kontratat runtime të aplikacionit

| Qëllimi | Operacionet |
| --- | --- |
| Regjistri, përmbajtja dhe politika | `read_event_contracts`, `configure_template`, `configure_policy`, `publish_policy`, `read_policy` |
| Punët dhe administrimi | `configure_worker`, `recover_unknown` |
| Inbox-i personal | `list_inbox`, `unread_count`, `read_notification`, `mark_read`, `acknowledge`, `archive_notice` |
| Preferenca dhe adresat | `configure_preference`, `read_preferences`, `register_endpoint`, `revoke_endpoint` |
| Thread-i dhe mesazhet | `create_thread`, `read_thread`, `add_participant`, `remove_participant`, `send_message`, `list_messages`, `confirm_message_receipt` |
| Auditi dhe gjurma | `configure_audit_grant`, `read_audit`, `read_trace`, `trace_inbox` |
| Retencioni | `configure_retention`, `apply_inbox_retention` |

## Integrimi me domenet ekzistuese

Ngjarjet me outbox në matricë përdorin skemën v1 të Workflow. Burimet native që nuk kanë outbox nuk kanë një `schema_version` të deklaruar. Klasifikimi i matricës është për vlerësimin e ekspozimit në paketë dhe ruan kufijtë e domenit. Në ngjarjet e paregjistruara, worker-i ruan rezultatin `UNSUPPORTED` nëse i merr nga publikuesi.

| Paketa | Prodhuesi autoritativ dhe klasat e ngjarjeve | Agregati dhe kufiri i autorizimit | Strategjia P02.11 dhe kushtet e ardhshme |
| --- | --- | --- | --- |
| P02.01 Hospital | `hospitalflow.hospitals`, trigger-i i mirëmbajtjes së rreshtit | ID e spitalit, fushë administrative | Gjendja e spitalit kushtëzon çdo akses. Ndryshimi i rreshtit nuk ka outbox njoftimesh. |
| P02.02 IAM | `authorization_events` për `profile.*`, `membership.*`, `role.*`, `permission.*` | Subjekti dhe anëtarësia, të dhëna të ndjeshme sigurie | Lexim i deleguar `SECURITY` për spital. Pa marrës dhe pa konfirmim njoftimi. Rregullat e auditit global janë të shtyra. |
| P02.03 Organization | `hospitalflow_org.record_event` në `organization_events` për INSERT/UPDATE/DELETE | Ndërtesë, kat, departament, repart, dhomë, shtrat, caktim dhome | Projeksion operacional i kufizuar te metadata për spital. Pa dorëzim. |
| P02.04 Patient/Staff | `hospitalflow_care.record_event` në `care_events` për INSERT/UPDATE | Pacient, lidhje, staf, departament, episod, vendndodhje, caktim ekipi, kontekst klinik | Projeksion vetëm për episodin dhe ekipin e autorizuar. Data klinike mbetet te Care. |
| P02.05 Workflow | `record_change` dhe outbox për kërkesat, detyrat, caktimet, varësitë, verifikimet dhe eskalimet | `requestId` dhe `resourceId`; kërkesë operative ose kontekst pacienti | Caktim operacional dhe krijim nga pacienti i lidhur sipas regjistrit. Konfirmimi vetëm me politikë. |
| P02.06 Doctor/Nurse | `hospitalflow_coordination.event`, `coordination.review.*`, `response.*`, `clarification.*`, `escalation.*`, `followup.*` | Kërkesa dhe detyra klinike, ekip aktiv | Thread-i përdor kërkesën dhe Care. Politika për ngjarjet e koordinimit kërkon marrëveshje të veçantë. |
| P02.07 Appointment | `hospitalflow_appointments.event`, katalog, orare, përjashtime, rezervime dhe listë pritjeje | Rezervimi ose burimi administrativ, pacient dhe profesionist sipas domenit | Audit i ruajtur, pa marrës automatik. Kujtesat dhe opt-in-i i vizitave janë të shtyra. |
| P02.08 Ambulance | `hospitalflow_ambulance.event`, flotë, ekuipazh, turn, mision, kujdes, transport, ETA, dorëzim dhe mbështetje | Misioni ose entiteti i flotës, spitali dërgues dhe detyra në mision | Historik domeni. Mesazhet e Emergjencës lidhen me misionin dhe revizionin e destinacionit përmes P02.09. |
| P02.09 Emergency | `hospitalflow_emergency.event`, raste, oferta dhe grante, ekipe, njoftime disponueshmërie, komunikim, dorëzim | Mesazhi ose rasti dhe misioni, grant ndërspitalor i vlefshëm | Vetëm `communication.recorded` materializohet për ekipin pritës. Oferta dhe ngjarja pasqyrë regjistrohen për audit. Pa transport të jashtëm. |
| P02.10.01 Cleaning | `hospitalflow_cleaning.event`, konfigurim, kërkesë, checklist, orar, ripunim dhe lifecycle | Kërkesa, dhoma, caktimi, kontroll operacional sipas departamentit | Integrim përmes caktimit autoritativ të Workflow kur plotësohet strategjia operative. Gjenerimi dhe verifikimi mbeten te Cleaning. |
| P02.10.02 Transport | `hospitalflow_transport.event`, caktime, parakushte, pajisje, faza, transferim vendndodhjeje dhe përjashtime | Kërkesa e transportit dhe pacienti i episodit, detyra/roli sipas domenit | Pa dërgim nga këto ngjarje. Pranimi dhe kthimi mbeten në lifecycle-in e transportit. |
| P02.10.03 Equipment | `hospitalflow_equipment.event`, inventar pajisjeje, defekt, kufizim, punë, planifikim dhe rezervim | Pajisja, rezervimi kohor ose kërkesa, kufiri i departamentit | Projeksion operacional për prova të lejuara. Eskalimi nga siguria e pajisjeve kërkon miratim dhe politikë domeni. |
| P02.10.04 Laboratory | `hospitalflow_laboratory.event`, katalog, porosi, kujdestari, përpunim, publikim dhe konfirmim | `result_releases` dhe versioni në audit, vetëm Care i autorizuar | Dy kontrata të publikimit. Ekipi aktual. E rëndësishmja kërkon vendim njerëzor. Konfirmimi klinik mbetet te Lab. |
| P02.10.05 Radiology | `hospitalflow_radiology.event`, ekzaminim, rezervim, transport, studim, publikim dhe konfirmim | `report_releases` dhe versioni në outbox, vetëm Care i autorizuar | Dy kontrata të publikimit. Ekipi aktual. Konfirmimi klinik dhe kthimi i pacientit mbeten të pavarur. |
| P02.10.06 Pharmacy | `hospitalflow_pharmacy.event`, katalog, inventar, lëvizje, kufizime, stok, kërkesa, përgatitje, dorëzim dhe kthime | Loti/kufizimi ose kërkesa, staf dhe vendndodhje e autorizuar | `inventory.batch_restricted` vetëm për gjurmim, duke përfshirë recall-in e burimit. Nuk propozohen vendime barnash ose marrës për recall pa politikë. |
| P02.10.07 Nutrition | `hospitalflow_nutrition.event`, dietë, alergji, kufizime, menu, kapacitet, përgatitje dhe dorëzim | Kërkesa dietike ose deklarimi i mbrojtur, Care dhe stafi Nutrition sipas veprimit | Vetëm `request.context_changed` për ekipin Care të caktuar. Ushqimet, alergjitë dhe detajet dietike qëndrojnë te Nutrition. |

## Fjalori i të dhënave

Tipat enum dhe vlerat e tyre përcaktohen në migrim. Çelësat e përbërë të spitalit janë pjesë e integritetit referencial. Të gjitha referencat përdorin `ON DELETE RESTRICT ON UPDATE RESTRICT`. Emërtimet e indekseve dhe kontrollet më poshtë janë nga DDL-ja e paketës. [DDL-ja e plotë](../../backend/prisma/migrations/20261204130000_create_communication_foundation/migration.sql).

<details>
<summary><code>event_contracts</code> — Regjistri i versioneve, burimit, formës dhe ndjeshmërisë.</summary>

```sql
CREATE TABLE hospitalflow_communication.event_contracts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type varchar(48) NOT NULL CHECK (event_type COLLATE "C" ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
    schema_version integer NOT NULL CHECK (schema_version>0),
    source_domain varchar(24) NOT NULL CHECK (source_domain COLLATE "C" ~ '^[a-z][a-z_]{0,23}$'),
    aggregate_kind varchar(24) NOT NULL CHECK (aggregate_kind COLLATE "C" ~ '^[A-Z][A-Z_]{0,23}$'),
    category hospitalflow_communication.notice_category NOT NULL,
    strategy hospitalflow_communication.recipient_kind NOT NULL,
    sensitive boolean NOT NULL,
    human_important boolean NOT NULL DEFAULT false,
    UNIQUE (event_type,schema_version),
    CHECK (NOT human_important OR strategy IN ('LAB_RELEASE','RADIOLOGY_RELEASE')),
    CHECK (strategy NOT IN ('CARE_TEAM','LINKED_PATIENT','LAB_RELEASE','RADIOLOGY_RELEASE','EMERGENCY_RECEIVER') OR sensitive)
);
```

</details>

<details>
<summary><code>message_templates</code> — Variant i miratuar i përmbajtjes në gjuhën e përcaktuar.</summary>

```sql
CREATE TABLE hospitalflow_communication.message_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    revision integer NOT NULL CHECK (revision>0),
    copy_key hospitalflow_communication.template_copy NOT NULL,
    locale hospitalflow_communication.template_locale NOT NULL,
    configured_by_membership_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code,revision),
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>policies</code> — Identitet i qëndrueshëm i konfigurimit spital–kontratë.</summary>

```sql
CREATE TABLE hospitalflow_communication.policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    contract_id uuid NOT NULL REFERENCES hospitalflow_communication.event_contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,contract_id),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,contract_id,id)
);
```

</details>

<details>
<summary><code>policy_revisions</code> — Aktivizim, përmbajtje, prioritet, konfirmim, eskalim dhe parametrat e retry-t.</summary>

```sql
CREATE TABLE hospitalflow_communication.policy_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    template_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    enabled boolean NOT NULL,
    priority hospitalflow_communication.notice_priority NOT NULL,
    mandatory boolean NOT NULL,
    ack_seconds integer CHECK (ack_seconds>0),
    escalate_to_care_lead boolean NOT NULL DEFAULT false,
    max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
    retry_seconds integer NOT NULL CHECK (retry_seconds BETWEEN 1 AND 604800),
    configured_by_membership_id uuid NOT NULL,
    recorded_xid varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text),
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,policy_id,revision),
    UNIQUE (hospital_id,contract_id,id),
    FOREIGN KEY (hospital_id,contract_id,policy_id) REFERENCES hospitalflow_communication.policies(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,template_id) REFERENCES hospitalflow_communication.message_templates(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (NOT escalate_to_care_lead OR (mandatory AND ack_seconds IS NOT NULL)),
    CHECK (ack_seconds IS NULL OR mandatory)
);
```

</details>

<details>
<summary><code>policy_channels</code> — Kanalet e fiksuara në transaksionin e publikimit.</summary>

```sql
CREATE TABLE hospitalflow_communication.policy_channels (
    hospital_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL,
    PRIMARY KEY (hospital_id,revision_id,channel),
    FOREIGN KEY (hospital_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>event_resolutions</code> — Një vlerësim i pandryshueshëm për një identitet outbox-i.</summary>

```sql
CREATE TABLE hospitalflow_communication.event_resolutions (
    event_id uuid PRIMARY KEY REFERENCES hospitalflow_workflow.outbox(event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    hospital_id uuid NOT NULL,
    contract_id uuid,
    revision_id uuid,
    outcome hospitalflow_communication.resolution_status NOT NULL,
    recipient_count integer NOT NULL CHECK (recipient_count>=0),
    evaluated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,event_id),
    FOREIGN KEY (hospital_id,event_id) REFERENCES hospitalflow_workflow.workflow_events(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (contract_id) REFERENCES hospitalflow_communication.event_contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,contract_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((outcome='UNSUPPORTED')=(contract_id IS NULL)),
    CHECK ((revision_id IS NULL)=(outcome IN ('UNSUPPORTED','NO_POLICY'))),
    CHECK ((outcome='MATERIALIZED')=(recipient_count>0))
);
```

</details>

<details>
<summary><code>notifications</code> — Njoftimi logjik me referencë të saktë te burimi dhe rishikimi.</summary>

```sql
CREATE TABLE hospitalflow_communication.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_hospital_id uuid NOT NULL,
    event_id uuid NOT NULL UNIQUE,
    contract_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    request_id uuid,
    resource_id uuid NOT NULL,
    version_reference uuid,
    category hospitalflow_communication.notice_category NOT NULL,
    priority hospitalflow_communication.notice_priority NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (source_hospital_id,id),
    FOREIGN KEY (source_hospital_id,event_id) REFERENCES hospitalflow_communication.event_resolutions(hospital_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (source_hospital_id,contract_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (source_hospital_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>recipients</code> — Anëtarësia, konteksti dhe gjendja individuale.</summary>

```sql
CREATE TABLE hospitalflow_communication.recipients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_hospital_id uuid NOT NULL,
    notification_id uuid NOT NULL,
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    context_kind hospitalflow_communication.recipient_kind NOT NULL,
    context_id uuid NOT NULL,
    incoming_id uuid,
    is_escalation boolean NOT NULL DEFAULT false,
    acknowledgment_due_at timestamptz(3),
    read_at timestamptz(3),
    acknowledged_at timestamptz(3),
    archived_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,membership_id,id),
    UNIQUE (notification_id,membership_id),
    FOREIGN KEY (source_hospital_id,notification_id) REFERENCES hospitalflow_communication.notifications(source_hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (context_kind<>'AUDIT_ONLY'),
    CHECK ((context_kind='EMERGENCY_RECEIVER')=(incoming_id IS NOT NULL)),
    CHECK (source_hospital_id=hospital_id OR context_kind='EMERGENCY_RECEIVER'),
    CHECK (NOT is_escalation OR acknowledgment_due_at IS NULL),
    CHECK (acknowledgment_due_at IS NULL OR acknowledgment_due_at>created_at),
    CHECK (read_at IS NULL OR read_at>=created_at),
    CHECK (acknowledged_at IS NULL OR (acknowledgment_due_at IS NOT NULL AND acknowledged_at>=created_at)),
    CHECK (archived_at IS NULL OR (read_at IS NOT NULL AND archived_at>=read_at
        AND (acknowledgment_due_at IS NULL OR acknowledged_at IS NOT NULL)))
);
CREATE INDEX communication_inbox_idx ON hospitalflow_communication.recipients(hospital_id,membership_id,created_at,id)
    WHERE archived_at IS NULL;
CREATE INDEX communication_due_ack_idx ON hospitalflow_communication.recipients(hospital_id,acknowledgment_due_at,id)
    WHERE acknowledgment_due_at IS NOT NULL AND acknowledged_at IS NULL;
```

</details>

<details>
<summary><code>preferences</code> — Historiku i konfigurimit për kategori dhe kanal.</summary>

```sql
CREATE TABLE hospitalflow_communication.preferences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    category hospitalflow_communication.notice_category NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    enabled boolean NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT preferences_member_channel_rev_uq UNIQUE (hospital_id,membership_id,category,channel,revision),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>channel_endpoints</code> — Adresë opake, provë e verifikimit dhe revokim.</summary>

```sql
CREATE TABLE hospitalflow_communication.channel_endpoints (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL CHECK (channel<>'IN_APP'),
    endpoint_reference uuid NOT NULL UNIQUE,
    verified_at timestamptz(3),
    verification_reference uuid UNIQUE,
    revoked_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT channel_endpoints_recipient_uq UNIQUE (hospital_id,membership_id,channel,id),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((verified_at IS NULL)=(verification_reference IS NULL)),
    CHECK (verified_at IS NULL OR verified_at>=created_at),
    CHECK (revoked_at IS NULL OR revoked_at>=COALESCE(verified_at,created_at))
);
CREATE UNIQUE INDEX communication_endpoint_active_idx ON hospitalflow_communication.channel_endpoints(hospital_id,membership_id,channel)
    WHERE revoked_at IS NULL;
```

</details>

<details>
<summary><code>worker_hospitals</code> — Lejimi i shprehur i worker-it për një spital.</summary>

```sql
CREATE TABLE hospitalflow_communication.worker_hospitals (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    enabled boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0)
);
```

</details>

<details>
<summary><code>claim_batches</code> — Kërkesa idempotente për një grup qirash të kufizuara.</summary>

```sql
CREATE TABLE hospitalflow_communication.claim_batches (
    id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    max_jobs integer NOT NULL CHECK (max_jobs BETWEEN 1 AND 50),
    lease_seconds integer NOT NULL CHECK (lease_seconds BETWEEN 1 AND 300),
    claimed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id)
);
```

</details>

<details>
<summary><code>delivery_jobs</code> — Gjendja, gatishmëria, kufijtë dhe token-i i tentativës.</summary>

```sql
CREATE TABLE hospitalflow_communication.delivery_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    endpoint_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL CHECK (channel<>'IN_APP'),
    status hospitalflow_communication.job_status NOT NULL DEFAULT 'QUEUED',
    available_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count>=0),
    max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
    retry_seconds integer NOT NULL CHECK (retry_seconds BETWEEN 1 AND 604800),
    lease_token uuid UNIQUE,
    lease_until timestamptz(3),
    last_error hospitalflow_communication.error_class,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (recipient_id,channel),
    FOREIGN KEY (hospital_id,membership_id,recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT delivery_jobs_endpoint_fk FOREIGN KEY (hospital_id,membership_id,channel,endpoint_id) REFERENCES hospitalflow_communication.channel_endpoints(hospital_id,membership_id,channel,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (attempt_count<=max_attempts),
    CHECK ((status='LEASED')=(lease_token IS NOT NULL)),
    CHECK ((lease_token IS NULL)=(lease_until IS NULL)),
    CHECK (status<>'LEASED' OR attempt_count>0),
    CHECK ((status IN ('RETRY_WAIT','FAILED','EXHAUSTED','UNKNOWN','BLOCKED'))=(last_error IS NOT NULL))
);
CREATE INDEX communication_job_available_idx ON hospitalflow_communication.delivery_jobs(hospital_id,available_at,id)
    WHERE status IN ('QUEUED','RETRY_WAIT');
CREATE INDEX communication_job_lease_idx ON hospitalflow_communication.delivery_jobs(hospital_id,lease_until,id)
    WHERE status='LEASED';
```

</details>

<details>
<summary><code>delivery_evidence</code> — Evidenca append-only për secilën tentativë dhe lloj prove.</summary>

```sql
CREATE TABLE hospitalflow_communication.delivery_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    job_id uuid NOT NULL,
    attempt integer NOT NULL CHECK (attempt>0),
    kind hospitalflow_communication.evidence_kind NOT NULL,
    fence uuid NOT NULL,
    batch_id uuid,
    evidence_reference uuid,
    error_class hospitalflow_communication.error_class,
    recorded_by_role varchar(63) NOT NULL,
    recorded_by_membership_id uuid,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (job_id,attempt,kind),
    FOREIGN KEY (hospital_id,job_id) REFERENCES hospitalflow_communication.delivery_jobs(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_communication.claim_batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT delivery_evidence_member_fk FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='CLAIMED')=(batch_id IS NOT NULL)),
    CHECK ((kind IN ('ACCEPTED','CONFIRMED','RECOVERED'))=(evidence_reference IS NOT NULL)),
    CHECK ((kind IN ('TEMPORARY_FAILURE','PERMANENT_FAILURE','UNKNOWN','BLOCKED'))=(error_class IS NOT NULL)),
    CHECK ((kind='RECOVERED')=(recorded_by_membership_id IS NOT NULL))
);
```

</details>

<details>
<summary><code>escalations</code> — Një rezultat i eskalimit për një detyrim të marrësit.</summary>

```sql
CREATE TABLE hospitalflow_communication.escalations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    recipient_id uuid NOT NULL UNIQUE,
    fallback_recipient_id uuid,
    outcome varchar(20) NOT NULL CHECK (outcome IN ('RECORDED','NO_FALLBACK','CONTEXT_REVOKED')),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT escalations_fallback_recipient_fk FOREIGN KEY (hospital_id,fallback_recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((outcome='RECORDED')=(fallback_recipient_id IS NOT NULL)),
    CHECK (fallback_recipient_id IS DISTINCT FROM recipient_id)
);
```

</details>

<details>
<summary><code>threads</code> — Një komunikim për kërkesë, me spital, pacient dhe episod të lidhur.</summary>

```sql
CREATE TABLE hospitalflow_communication.threads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    created_by_membership_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,request_id),
    UNIQUE (hospital_id,id,encounter_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,created_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>thread_participants</code> — Periudhë pjesëmarrjeje e lidhur me caktimin Care.</summary>

```sql
CREATE TABLE hospitalflow_communication.thread_participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    care_assignment_id uuid NOT NULL,
    added_by_membership_id uuid NOT NULL,
    removed_by_membership_id uuid,
    joined_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at timestamptz(3),
    CONSTRAINT thread_participants_identity_uq UNIQUE (hospital_id,thread_id,membership_id,id),
    CONSTRAINT thread_participant_context_fk FOREIGN KEY (hospital_id,thread_id,encounter_id) REFERENCES hospitalflow_communication.threads(hospital_id,id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participant_care_fk FOREIGN KEY (hospital_id,encounter_id,care_assignment_id) REFERENCES hospitalflow_care.care_team_assignments(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participants_added_by_fk FOREIGN KEY (hospital_id,added_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participants_removed_by_fk FOREIGN KEY (hospital_id,removed_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((removed_at IS NULL)=(removed_by_membership_id IS NULL)),
    CHECK (removed_at IS NULL OR removed_at>=joined_at)
);
CREATE UNIQUE INDEX communication_current_participant ON hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id)
    WHERE removed_at IS NULL;
```

</details>

<details>
<summary><code>messages</code> — Mesazh i pandryshueshëm me aktor dhe periudhë pjesëmarrjeje të verifikuar.</summary>

```sql
CREATE TABLE hospitalflow_communication.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    sender_membership_id uuid NOT NULL,
    sender_participant_id uuid NOT NULL,
    body varchar(1000) NOT NULL CHECK (body<>'' AND btrim(body)=body AND body !~ '[[:cntrl:]]'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,thread_id,id),
    CONSTRAINT messages_sender_participant_fk FOREIGN KEY (hospital_id,thread_id,sender_membership_id,sender_participant_id)
        REFERENCES hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX communication_thread_messages_idx ON hospitalflow_communication.messages(hospital_id,thread_id,created_at,id);
```

</details>

<details>
<summary><code>message_receipts</code> — Dëshmi individuale e pranimit të shprehur të mesazhit.</summary>

```sql
CREATE TABLE hospitalflow_communication.message_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    message_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    participant_id uuid NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,message_id,membership_id),
    FOREIGN KEY (hospital_id,thread_id,message_id) REFERENCES hospitalflow_communication.messages(hospital_id,thread_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT message_receipts_participant_fk FOREIGN KEY (hospital_id,thread_id,membership_id,participant_id)
        REFERENCES hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

<details>
<summary><code>audit_grants</code> — Grant i deleguar operacional ose sigurie, me gjurmë të revokimit.</summary>

```sql
CREATE TABLE hospitalflow_communication.audit_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    scope hospitalflow_communication.audit_scope NOT NULL CHECK (scope IN ('OPERATIONAL','SECURITY')),
    granted_by_membership_id uuid NOT NULL,
    revoked_by_membership_id uuid,
    granted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at timestamptz(3),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,granted_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revoked_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (membership_id<>granted_by_membership_id),
    CHECK ((revoked_at IS NULL)=(revoked_by_membership_id IS NULL)),
    CHECK (revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE UNIQUE INDEX communication_current_audit_grant ON hospitalflow_communication.audit_grants(hospital_id,membership_id,scope)
    WHERE revoked_at IS NULL;
```

</details>

<details>
<summary><code>retention_policies</code> — Rishikim i retencionit për një spital dhe një fushë.</summary>

```sql
CREATE TABLE hospitalflow_communication.retention_policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    scope hospitalflow_communication.retention_scope NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    minimum_days integer NOT NULL CHECK (minimum_days BETWEEN 1 AND 36500),
    enabled boolean NOT NULL,
    configured_by_membership_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,scope,revision),
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
```

</details>

Migrimi shton gjithashtu `care_team_assignments_communication_context_uq` për `(hospital_id,encounter_id,id)` dhe zgjeron kontrollin ekzistues të burimit të `workflow_events` për auditin pa kërkesë `communication.audit.%`. Migrimet historike ruajnë byte-t dhe identifikuesit e tyre.

## Gjurmueshmëria CN-01–CN-20

CN-të identifikohen si katalog i propozuar në specifikimin e P02.11. Ato mapohen te objektivat e fushëveprimit të miratuar për databazën. Regjistrat e përdorimit dhe identifikuesit e miratuar të pakove të mëparshme mbeten referencat e domeneve. Kolona e provës përmbledh testet e integrimit dhe kushtet e pranimit. Dorëzimi i funksioneve te përdoruesi kërkon fazat e API-së dhe ndërfaqes.

| Kërkesa | Entitetet dhe operacionet | Leja dhe prova e pranimit | Pjesa e shtyrë |
| --- | --- | --- | --- |
| CN-01 Gjenerimi i ngjarjes | `workflow_events`, `outbox`, `event_contracts`, `event_resolutions` | Prodhuesi i domenit dhe worker-i i spitalit. Ngjarja dhe ID-ja mbijetojnë, rollback-u heq shkrimet e pambaruara dhe ngjarja e panjohur ruhet si `UNSUPPORTED`. | Publisher-i dhe kontratat e ardhshme të eventeve. |
| CN-02 Marrës të autorizuar | `recipients`, `materialize_event` | Worker specifik, anëtarësi, leje dhe kontekst aktiv. Prova me caktim, pacient të lidhur, Care dhe grant Emergjence. | Strategjitë e tjera kërkojnë rregulla të miratuara. |
| CN-03 Njoftim në aplikacion | `notifications`, `policy_revisions`, `materialize_event` | Worker dhe politikë aktive. Një njoftim për ngjarje, një rresht për marrës. | UI dhe rruga e aplikacionit. |
| CN-04 Inbox personal | `list_inbox`, `read_notification`, `unread_count` | `notification.inbox.read`. Filtrat, cursor-i i kufizuar, pronësia dhe ndërprerja pas revokimit testohen. | Sinkronizimi i klientit. |
| CN-05 Shënim si i lexuar | `recipients.read_at`, `mark_read` | `notification.inbox.update`. Thirrjet e përsëritura ruajnë kohën dhe nuk prekin marrësin tjetër. | Përditësimi i ndërfaqes. |
| CN-06 Konfirmim i rëndësishëm | `acknowledgment_due_at`, `acknowledge` | `notification.acknowledge`. Detyrimi i konfiguruar, pronësia dhe testi me publikimin e saktë dhe konfirmim klinik ende bosh. | Procedurat urgjente dhe afatet e miratuara realisht. |
| CN-07 Preferenca | `preferences`, `configure_preference`, `read_preferences` | `notification.preference.manage`. Opt-out-i opsional dhe përjashtimi për inbox-in e detyrueshëm testohen. | Orë qetësie dhe zgjedhje individuale gjuhe. |
| CN-08 Prioritet | `policy_revisions.priority`, `publish_policy` | `notification.policy.manage`. Konkurrohet për version, `CRITICAL` refuzohet në konfigurimin operacional dhe pranohet vetëm pas evidencës njerëzore. | Qeverisja operative e prioriteteve. |
| CN-09 Kanal i autorizuar | `channel_endpoints`, `register_endpoint`, `verify_endpoint`, `revoke_endpoint` | `notification.channel.manage` dhe worker për provën opake. Numërimi i punëve kontrollon verifikimin, pronësinë dhe revokimin. | Tokenë të pajisjeve dhe verifikim me ofrues real. |
| CN-10 Gjurmimi i dorëzimit | `delivery_jobs`, `delivery_evidence`, `record_outcome`, `confirm_provider_receipt` | Worker i autorizuar. Job-i `QUEUED`, pranimi dhe konfirmimi i pavarur janë të dallueshëm në test. | Marrja reale dhe dëshmitë e ofruesve. |
| CN-11 Retry | `claim_batches`, `renew_lease`, `recover_unknown` | Worker, ose `notification.delivery.retry` për rikuperimin administrativ. Qiraja, shterimi, gabimi permanent, pritja dhe prova e mosdërgimit testohen. | Rakordim dhe survejim operacional. |
| CN-12 Ndalim i dublikatave | `event_resolutions`, `recipients`, `delivery_jobs`, idempotenca Workflow | Worker dhe çelësat e çastit të duhur. Konkurrenca jep një rezultat dhe token i vjetër refuzohet. | Deduplikimi me ofruesin. |
| CN-13 Thread i autorizuar | `threads`, `thread_participants`, `create_thread`, `add_participant`, `remove_participant` | `communication.thread.create` dhe `communication.participant.manage`. Vetëm Care aktiv dhe pjesëmarrje e regjistruar. | Kontekste të tjera komunikimi. |
| CN-14 Dërgimi i mesazhit | `messages`, `send_message`, `list_messages` | `communication.message.send/read`. Aktori i besuar, kufiri i tekstit, replay-i, historia dhe revokimi testohen. | API, UI, bashkëngjitje dhe realtime. |
| CN-15 Marrja e mesazhit | `message_receipts`, `confirm_message_receipt` | `communication.message.acknowledge`. Marrësi konfirmon mesazhin e tjetrit një herë. | Sinjalizimi në klient. |
| CN-16 Eskalimi | `escalations`, `escalate_due` | Worker i spitalit, politikë aktive në momentin e materializimit, afat, detyrim i pakonfirmuar dhe mjek i caktuar. Lock-u me konfirmimin dhe patjetërsueshmëria testohen. | Scheduler-i dhe qeverisja e procedurës urgjente. |
| CN-17 Historik njoftimesh | `list_inbox` me historie, `trace_inbox` | `notification.inbox.read` dhe `audit.trace.read`. Ruhet gjendja personale dhe filtrohet pas revokimit. | Eksport dhe analiza agregate të miratuara. |
| CN-18 Historik auditimi | `audit_grants`, `read_audit` | `audit.history.read`, `audit.security.read` dhe `audit.clinical.read` me kontratat përkatëse. Refuzohet leximi ndërspitalor dhe auditimi i klinikës nga administratori pa kontekst. | Audit në nivel platforme dhe eksport i autorizuar. |
| CN-19 Gjurmë ndër-domenore | `read_trace`, `trace_inbox`, audit/outbox/idempotencë | `audit.trace.read` dhe kontekst aktual. IDs origjinale, pa correlation/causation të sajuara dhe me projeksion të kufizuar pritës. | Instrumentim OpenTelemetry dhe përcjellje trace nga publisher-i. |
| CN-20 Retencion | `retention_policies`, `configure_retention`, `apply_inbox_retention` | `notification.retention.manage`. Pa politikë nuk arkivohet. Arkivimi ruan provat dhe detyrimet e pambyllura. | Politika ligjore dhe fshirje e miratuar. |

## Integrimi i ardhshëm

| Komponenti | Kontrata SQL dhe autorizimi | Sjellja operative e shtyrë |
| --- | --- | --- |
| NestJS Notification Service | `DatabaseService.transactionAs` me subjektin e backend-it. API-të e inbox-it, preferencave, konfigurimit dhe komunikimit janë të kufizuara sipas anëtarësisë. | DTO me tipat e skemës, kontrata HTTP, rate limits, validimi i klientit dhe retry me të njëjtin çelës kur lejohet. |
| Publisher-i Workflow | Publikon `event_id`, `hospital_id`, `event_type`, `schema_version` dhe payload-in minimal të outbox-it autoritativ. Duhet principal i veçantë me akses të kufizuar në operacionin e publikimit. | Cursor, riprodhim pas dështimit, handoff at-least-once dhe checkpoint. Identitetet ekzistuese nuk ndryshojnë. |
| Materializuesi | `materialize_event(h,event_id)` me worker-in e lejuar. E njëjta ngjarje jep të njëjtin rezultat. | Monitorim i rezultateve të pazgjidhura, ritest i autorizuar i kontratave të reja dhe koordinim me publisher-in. |
| Delivery worker dhe retry | `claim_jobs`, `renew_lease`, `begin_submission`, `record_outcome`, `confirm_provider_receipt`. Commit para rrjetit. Kur skadon, qiraja e vjetër nuk mund të ndryshojë job-in. `UNKNOWN` pret provë. | Përcjellja e token-it, backoff operacional, rakordim, deduplikim i ofruesit, limite, ndërprerje dhe kuadër për ndarjen e kredencialeve. |
| Eskalimi | `escalate_due` merr recipient-in e saktë nga një listë kandidatësh të autorizuar, deduplikon detyrimin dhe ruan arsyen. | Mekanizëm i kufizuar për zgjedhjen e detyrimeve të maturuara, orari, kanali urgjent, procedura njerëzore dhe përgjegjësia e verifikuar. |
| Expo, FCM, APNs, WebSocket, email dhe SMS | `register_endpoint`, `verify_endpoint`, `revoke_endpoint` dhe `begin_submission`. Transporti merr UUID opak dhe përmbajtje të përgjithshme. | Dyqan sekret i adresave reale, prova autentike, refresh token-ash, leje të pajisjes, payload minimal dhe ripranimi pas lidhjes. Secili kanal kërkon politikë të veçantë. |
| Inbox mobil, deeplink dhe reconnect | `list_inbox`, `unread_count`, `read_notification`, `mark_read`, `acknowledge` me cursor. Hapja e resursit kalon përmes autorizimit të vet domenit. | Përditësimi inkremental, offline, invalidimi i përmbajtjes pas revokimit, rakordimi dhe përvoja e përdoruesit. |
| Observability | ACK-audit i request-it, event ID, job ID, kohë teknike, tentativa dhe gjendja. | Spans për publish, materializim, claim dhe transport, propagated trace context i miratuar dhe metrika pa payload/pacient. [OpenTelemetry Traces](https://opentelemetry.io/docs/concepts/signals/traces/). |

### Varësitë për P02.12

P02.12 duhet të marrë fragmentin e skemës Prisma, migrimin dhe kontratat SQL si bazë integrimi. Duhet të përcaktojë provisionimin e principalit me privilegje minimale, kontratën e dorëzimit të event ID-ve nga outbox-i dhe kontrollin e përbashkët të 17 migrimeve, RLS, grant-eve dhe rrugëve të autorizimit. Për integrimin duhen politika dhe template spitali me gjurmë versioni dhe kontrata sessioni për IAM. P02.12 duhet të ruajë dallimin mes historikut të domenit dhe provës së dorëzimit. Konsumatorët e autorizuar përdorin API-të e transaksionit. RLS dhe politikat e domenit vazhdojnë të kontrollojnë burimin e referencuar.

### Kërkesa të shtyra dhe kufizime

- **E implementuar në databazë** — ngjarjet e lidhura, inbox-i, preferencat, lease dhe fencing, evidenca, thread-et, auditimi dhe retencioni pa fshirje.
- **E pjesshme** — trajtimi i të panjohurave, grant-et, adresat opake, verifikimi i përdoruesit dhe eskalimi kanë kontrata dhe prova sintetike. Për operim real duhen shërbimet, monitorimi, credential rotation dhe politika të pranuara. Kufijtë e batch-eve nuk janë matje kapaciteti.
- **E shtyrë** — push, email, SMS, WebSocket, pajisjet reale, lifecycle-i i token-it, secret store, rakordimi me ofruesin dhe rikuperimi nga ndërprerja. Nuk ka komponent dispatcher aktiv.
- **E shtyrë** — inbox-i mobil, offline, zbulimi i aksesit të revokuar në klient, attachment, zë, video, moderim dhe eksport auditimi.
- **Në pritje të qeverisjes** — afate klinike, procedura urgjente, fusha e auditit të platformës, qëndrimi ligjor i të dhënave, retencioni dhe fshirjet e autorizuara.
- **Pa test real** — infrastrukturë e jashtme, përdorim fizik klinik, throughput i prodhimit dhe rikuperim nga ndërprerje e ofruesit. Provat klinike dhe grupi i kërkesave të tjera mbeten në dokumentet historike të pakove.

## Inventari i emrave të ngjarjeve

Kjo listë regjistron emrat dhe familjet nga thirrjet e prodhuesve të outbox-it në 16 migrimet e mëparshme. Shenja `*` shënon një prapashtesë që funksioni i domenit e ndërton nga lloji ose gjendja e autorizuar. Matrica përcakton autorizimin dhe zbatueshmërinë e njoftimit për secilën familje.

- **Koordinimi mjek–infermier** — `coordination.clarification.requested`, `coordination.clarification.supplied`, `coordination.escalation.created`, `coordination.followup.completed`, `coordination.followup.created`, `coordination.followup.started`, `coordination.response.acknowledged`, `coordination.response.amended`, `coordination.response.submitted`, `coordination.response.superseded`, `coordination.review.accepted`, `coordination.review.created`, `coordination.review.resolved`. [Prodhuesi `hospitalflow_coordination.event`](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql).
- **Vizitat** — `appointment.booking.*`, `appointment.booking.created`, `appointment.booking.expired`, `appointment.booking.replacement`, `appointment.booking.rescheduled`, `appointment.checked_in`, `appointment.exception.created`, `appointment.exception.retired`, `appointment.provider.changed`, `appointment.schedule.created`, `appointment.schedule.retired`, `appointment.specialization.changed`, `appointment.staff_specialization.changed`, `appointment.started`, `appointment.type.changed`, `appointment.waiting.joined`, `appointment.waiting.withdrawn`. [Prodhuesi `hospitalflow_appointments.event`](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql).
- **Ambulanca** — `ambulance.assignment.ended`, `ambulance.care.recorded`, `ambulance.catalog.retired`, `ambulance.crew.membership`, `ambulance.crew.registered`, `ambulance.destination.selected`, `ambulance.encounter.registered`, `ambulance.equipment.inspected`, `ambulance.equipment.requirement_created`, `ambulance.fleet.capability_created`, `ambulance.fleet.capability_mapped`, `ambulance.fleet.type_created`, `ambulance.fleet.vehicle_registered`, `ambulance.fleet.vehicle_retired`, `ambulance.handover.prepared`, `ambulance.handover.submitted`, `ambulance.mission.*`, `ambulance.mission.assigned`, `ambulance.scene.recorded`, `ambulance.shift.closed`, `ambulance.shift.opened`, `ambulance.support.requested`, `ambulance.support.withdrawn`, `ambulance.transport.*`, `ambulance.transport.eta_updated`, `ambulance.vehicle.availability`, `ambulance.vehicle.readiness_confirmed`. [Prodhuesi `hospitalflow_ambulance.event`](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql).
- **Emergjenca** — `emergency.arrival.*`, `emergency.case.closed`, `emergency.case.coordination_updated`, `emergency.case.registered`, `emergency.classification.recorded`, `emergency.communication.acknowledged`, `emergency.communication.available`, `emergency.communication.recorded`, `emergency.handover.*`, `emergency.handover.accepted`, `emergency.handover.clarified`, `emergency.incoming.acknowledged`, `emergency.incoming.offered`, `emergency.location.*`, `emergency.mission.assigned`, `emergency.mission.completed`, `emergency.mission.linked`, `emergency.mission.reassigned`, `emergency.preparation.*`, `emergency.preparation.assigned`, `emergency.preparation.configured`, `emergency.readiness.confirmed`, `emergency.receiver.configured`, `emergency.responsibility.transferred`, `emergency.room.released`, `emergency.room.reserved`, `emergency.sharing.*`, `emergency.sharing.authorized`, `emergency.specialist.*`, `emergency.specialist.cancelled`, `emergency.specialist.requested`, `emergency.staff.availability_declared`, `emergency.support.closed`, `emergency.support.requested`, `emergency.team.acknowledged`, `emergency.team.assigned`, `emergency.team.configured`, `emergency.team.member_added`, `emergency.team.member_removed`, `emergency.team.released`. Emrat dinamikë përdorin `lower(report.kind::text)|| CASE WHEN acknowledge THEN '.acknowledged' ELSE '.received' END`. [Prodhuesi `hospitalflow_emergency.event`](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql).
- **Pastrimi** — `cleaning.checklist.recorded`, `cleaning.config.category.activity`, `cleaning.config.category.created`, `cleaning.config.checklist.created`, `cleaning.config.checklist.published`, `cleaning.config.location.created`, `cleaning.config.schedule.revised`, `cleaning.request.created`, `cleaning.schedule.generated`, `cleaning.work.corrective_created`. [Prodhuesi `hospitalflow_cleaning.event`](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql).
- **Transporti** — `transport.condition.escalated`, `transport.condition.resolved`, `transport.config.destination`, `transport.config.equipment`, `transport.config.mode`, `transport.equipment.released`, `transport.equipment.reserved`, `transport.location.transferred`, `transport.prerequisite.evaluated`, `transport.request.created`, `transport.request.rescheduled`, `transport.return.created`, `transport.task.accepted`, `transport.task.assigned`, `transport.task.declined`. Emrat dinamikë përdorin `event_kind`. [Prodhuesi `hospitalflow_transport.event`](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql).
- **Pajisjet** — `equipment.asset.activation_changed`, `equipment.asset.registered`, `equipment.asset.relocated`, `equipment.asset.retired`, `equipment.asset.steward_changed`, `equipment.category.configured`, `equipment.checklist.published`, `equipment.defect.reported`, `equipment.defect.resolved`, `equipment.inspection.recorded`, `equipment.laboratory.attention_required`, `equipment.priority.changed`, `equipment.radiology.attention_required`, `equipment.repair.rejected`, `equipment.repair.verified`, `equipment.request.cancelled`, `equipment.request.completed`, `equipment.request.created`, `equipment.reservation.activated`, `equipment.reservation.confirmed`, `equipment.reservation.created`, `equipment.reservation.planned`, `equipment.reservation.released`, `equipment.restriction.recorded`, `equipment.schedule.generated`, `equipment.schedule.revised`, `equipment.service.restored`, `equipment.task.accepted`, `equipment.task.assigned`, `equipment.task.declined`, `equipment.transport.attention_required`, `equipment.work.corrective_created`, `equipment.work.recorded`, `equipment.work.started`, `equipment.work.submitted`. [Prodhuesi `hospitalflow_equipment.event`](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql).
- **Laboratori** — `laboratory.catalog.specimen_type`, `laboratory.catalog.test_config`, `laboratory.catalog.test_published`, `laboratory.equipment.released`, `laboratory.equipment.reserved`, `laboratory.order.cancelled`, `laboratory.order.completed`, `laboratory.order.created`, `laboratory.order.dependency_added`, `laboratory.order.item_added`, `laboratory.order.item_cancelled`, `laboratory.order.reviewed`, `laboratory.processing.accepted`, `laboratory.processing.assigned`, `laboratory.processing.completed`, `laboratory.processing.declined`, `laboratory.processing.interrupted`, `laboratory.processing.preparation_cancelled`, `laboratory.processing.prepared`, `laboratory.processing.started`, `laboratory.result.acknowledged`, `laboratory.result.correction_recorded`, `laboratory.result.important_notice`, `laboratory.result.recorded`, `laboratory.result.rejected`, `laboratory.result.released`, `laboratory.result.submitted`, `laboratory.result.verified`, `laboratory.specimen.*`, `laboratory.specimen.replacement_registered`. [Prodhuesi `hospitalflow_laboratory.event`](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql).
- **Radiologjia** — `radiology.catalog.configured`, `radiology.catalog.published`, `radiology.equipment.reservation_resolved`, `radiology.examination.arrived`, `radiology.examination.clearance_recorded`, `radiology.examination.completed`, `radiology.examination.interrupted`, `radiology.examination.operator_accepted`, `radiology.examination.operator_assigned`, `radiology.examination.operator_declined`, `radiology.examination.started`, `radiology.preparation.recorded`, `radiology.report.acknowledged`, `radiology.report.author_assigned`, `radiology.report.correction_recorded`, `radiology.report.important_notice`, `radiology.report.recorded`, `radiology.report.rejected`, `radiology.report.released`, `radiology.report.submitted`, `radiology.report.verified`, `radiology.request.cancelled`, `radiology.request.completed`, `radiology.request.created`, `radiology.request.item_accepted`, `radiology.request.item_added`, `radiology.request.item_cancelled`, `radiology.request.item_rejected`, `radiology.schedule.cancelled`, `radiology.schedule.confirmed`, `radiology.schedule.missed`, `radiology.schedule.rescheduled`, `radiology.study.registered`, `radiology.transport.linked`. [Prodhuesi `hospitalflow_radiology.event`](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql).
- **Farmacia** — `pharmacy.catalog.product_configured`, `pharmacy.catalog.revision_published`, `pharmacy.catalog.unit_configured`, `pharmacy.handover.discrepancy`, `pharmacy.handover.issued`, `pharmacy.handover.received`, `pharmacy.inventory.batch_registered`, `pharmacy.inventory.batch_restricted`, `pharmacy.inventory.count_recorded`, `pharmacy.inventory.count_resolved`, `pharmacy.inventory.disposal_reported`, `pharmacy.inventory.location_configured`, `pharmacy.inventory.restriction_cleared`, `pharmacy.inventory.stock_received`, `pharmacy.inventory.stock_transferred`, `pharmacy.preparation.recorded`, `pharmacy.preparation.rejected`, `pharmacy.preparation.verified`, `pharmacy.request.assigned`, `pharmacy.request.assignment_accepted`, `pharmacy.request.assignment_declined`, `pharmacy.request.cancelled`, `pharmacy.request.completed`, `pharmacy.request.created`, `pharmacy.request.dependency_added`, `pharmacy.request.item_added`, `pharmacy.request.item_cancelled`, `pharmacy.request.item_corrected`, `pharmacy.request.item_reviewed`, `pharmacy.return.quarantined`, `pharmacy.stock.released`, `pharmacy.stock.reserved`. [Prodhuesi `hospitalflow_pharmacy.event`](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql).
- **Ushqyerja** — `nutrition.clinical.diet_authorized`, `nutrition.clinical.preference_recorded`, `nutrition.clinical.restriction_recorded`, `nutrition.clinical.restriction_revoked`, `nutrition.clinical.sensitivity_decided`, `nutrition.clinical.sensitivity_reported`, `nutrition.config.allergen`, `nutrition.config.diet`, `nutrition.config.ingredient`, `nutrition.config.ingredient_revision`, `nutrition.config.meal`, `nutrition.config.meal_revision`, `nutrition.config.offer_revision`, `nutrition.config.period`, `nutrition.config.policy`, `nutrition.delivery.exception_reported`, `nutrition.delivery.exception_resolved`, `nutrition.meal.delivery_reported`, `nutrition.meal.issued`, `nutrition.meal.prepared`, `nutrition.meal.receipt_disputed`, `nutrition.meal.received`, `nutrition.meal.rejected`, `nutrition.meal.verified`, `nutrition.portions.released`, `nutrition.portions.reserved`, `nutrition.request.cancel_pending`, `nutrition.request.cancelled`, `nutrition.request.completed`, `nutrition.request.context_changed`, `nutrition.request.created`, `nutrition.request.modified`, `nutrition.request.reviewed`, `nutrition.task.accepted`, `nutrition.task.assigned`, `nutrition.task.declined`. [Prodhuesi `hospitalflow_nutrition.event`](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql).

- **Hospital** — rreshti `hospitals` dhe trigger-i i mirëmbajtjes së rreshtit. [Migrimi i Hospital](../../backend/prisma/migrations/20261130110000_create_hospital_foundation/migration.sql).
- **IAM** — `profile.disabled`, `profile.enabled`, `membership.created`, `membership.activated`, `membership.suspended`, `membership.revoked`, `role.assigned`, `role.revoked`, `permission.mapped`, `permission.unmapped`. [Migrimi i IAM](../../backend/prisma/migrations/20261130120000_create_identity_authorization/migration.sql).
- **Organization** — `buildings`, `floors`, `departments`, `wards`, `rooms`, `beds`, `room_assignments` me veprimet e mbështetura `INSERT`, `UPDATE`, `DELETE`. [Migrimi i Organization](../../backend/prisma/migrations/20261130130000_create_hospital_organization/migration.sql).
- **Care** — `patients`, `patient_account_links`, `staff`, `staff_department_assignments`, `encounters`, `encounter_locations`, `care_team_assignments` me `INSERT` ose `UPDATE`. [Migrimi i Care](../../backend/prisma/migrations/20261130140000_create_patient_staff_foundation/migration.sql).
- **Workflow** — `service_requests.*`, `tasks.*`, `task_assignments.*`, `task_dependencies.*`, `task_verifications.*`, `task_escalations.*`. `record_change` nxjerr llojin nga tabela dhe ndryshimi i gjendjes. [Migrimi i Workflow](../../backend/prisma/migrations/20261130150000_create_shared_workflow/migration.sql).

## Provat e validimit

Validimi përfundimtar u ekzekutua në PostgreSQL **18.0** në loopback, Node.js **24.22.1**, npm **11.19.1** dhe Prisma CLI/Client/Adapter PG **7.10.1**. Katalogu konfirmoi **243 tabela domeni** (+21), **23 role IAM** (+0), **338 leje** (+22) dhe **776 hartëzime rol–leje** (+83). Roli PostgreSQL i worker-it është principal teknik jashtë 23 roleve IAM. U verifikuan 30 kontrata runtime dhe 8 kontrata worker, pa `EXECUTE` për outsider te funksionet Communication. RLS është aktive në 21/21 tabela të reja dhe të dy principalët kanë zero leje direkte DML në to.

| Ekzekutimi | Exit code | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | NestJS build dhe Prisma Client generation 7.10.1 në prebuild. |
| `npm.cmd run lint` | 0 | Backend dhe testet. |
| `node_modules/.bin/tsc.cmd --noEmit` në `backend` | 0 | TypeScript backend. |
| `node_modules/.bin/tsc.cmd --noEmit` në `mobile` | 0 | TypeScript mobile. |
| `node_modules/.bin/vitest.cmd run` | 0 | 20 teste unit, 0 dështime, 0 të anashkaluara. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts` | 0 | 5 teste E2E, 0 dështime, 0 të anashkaluara. |
| `node node_modules/prisma/build/index.js validate` | 0 | Modeli Prisma është i vlefshëm. |
| `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile <temp>` | 0 | 17 skedarë, 429 teste PostgreSQL të kaluara, 0 dështime, 0 të anashkaluara. Pretest-i gjeneroi Client-in. |
| `prisma migrate deploy` nga suite-a Hospital | 0 | Të 17 migrimet nga databaza bosh, më pas pa migrime në pritje. |
| `prisma migrate deploy --config <stage-nutrition>` dhe `prisma migrate deploy` | 0 | Kalim 16→17 dhe riekzekutim. Historiku, outbox-i, stoku dhe ledger-i, alergjia dhe evidenca, kapaciteti dhe rezervimi i pajisjes u krahasuan para/pas. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Skema e vendosur përputhet me modelin Prisma. Kontrollet e SQL-së përtej modelit u kryen me katalog dhe teste. |
| `Get-FileHash -Algorithm SHA256` dhe `_prisma_migrations` | 0 | 16 checksum-et historike përputhen me regjistrin e P02.10.07 dhe 17 checksum-et e vendosur përputhen me skedarët. |
| `npm run prepare:runtime -- <temp>`, `npm ci --omit=dev --no-audit --no-fund` | 0 | Artefakt i veçuar me Client-in që njeh `CommunicationNotification` dhe instalim pa Prisma CLI. |
| `node --import <loopback-only> dist/main.js` | 0 i harness-it | `NODE_ENV=production`, PostgreSQL sintetik me runtime jopronar dhe `GET /health/ready` HTTP 200. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0` | 0 | 0 gjetje në çdo nivel. |
| `npm.cmd audit --json --omit=dev --registry=https://registry.npmjs.org --fetch-retries=0` | 0 | 0 gjetje në varësitë e prodhimit. |
| `git diff --check`, `git status --short --branch` | 0 | Pa gabime whitespace. Dega `feature/hospitalflow-one-architecture` me punën lokale të pranishme. |

Totali përfundimtar është **454 teste të kaluara**, **0 të dështuara**, **0 të anashkaluara**. Të 428 testet ekzistuese janë pjesë e këtij totali. 26 teste janë të reja. 22 janë në suite-n Communication dhe nga një në Emergency, Laboratory, Radiology dhe Nutrition. Për Communication, përgatitja e fixturës përfshirë migrimet dhe historikun sintetik zgjati 52 682 ms. Shuma e kohëve të 22 rasteve ishte 12 728 ms, përfshirë provat me skadim qiraje. Ekzekutimi i plotë PostgreSQL zgjati 363,68 s me disa suite paralele. Kohët përshkruajnë këtë mjedis testimi.

Mbulimi përfshin race ndërmjet materializuesve të të njëjtës ngjarje, claim të ndarë ndërmjet dy lidhjeve, rimarrje një herë, refuzim të token-it të vjetër, regjistrim idempotent të rezultatit, retry dhe shterim, revokim përpara dërgimit, lexim ndaj ricaktimit, konfirmim ndaj eskalimit dhe heqje pjesëmarrësi ndaj dërgimit. Suite-at e domenit prodhuan evente sintetike autentike, përfshirë dy kontratat secila të Laboratory dhe Radiology, ndryshimin Nutrition dhe ndarjen e Emergjencës. Testet e mëparshme ruajnë mbulimin e domain lifecycle, rezervimeve kanonike, stokut dhe kapacitetit.

### Dështimet e vëzhguara dhe korrigjimet

- Prisma format ktheu `P1012` kur lidhja e pjesëmarrësit përdorte një kriter unik që mungonte nga modeli ekzistues Care. Skema mori `@@unique` me emrin dhe kolonat e constraint-it SQL.
- Në sandbox, `initdb` u bllokua nga token-i Windows dhe auditimi npm nga rrjeti. Provat u ekzekutuan me autorizim për PostgreSQL në loopback dhe regjistrin publik npm. Të dy auditimet përfundimtare kthyen zero gjetje.
- Fixture-a e hershme tentoi krijimin e një episodi në gjendjen `ACTIVE` dhe ofertën e Nutrition pa revizionin e kërkuar. Episodi fillon `REGISTERED`. Oferta dhe stoku krijohen tani përmes operacioneve të tyre të databazës me të dhëna sintetike të plota. Kontrollet e domeneve mbetën në fuqi.
- Materializimi i rëndësisë laboratorike kërkonte fillimisht `versionId` te payload-i i outbox-it. Historiku i Lab e ruan në audit dhe outbox-i mban vetëm referencat minimale. Adapter-i tani verifikon auditin e saktë kundrejt publikimit, ndërsa Radiology përdor fushën e versionit në outbox-in e vet.
- Fixture-a radiologjike ka tre anëtarë aktivë. Kontrolli përfundimtar verifikon anëtarësinë e mjekut dhe të dy infermierëve për të dy kontratat, bashkë me përjashtimin e stafit të palidhur.
- Nisja e parë e PostgreSQL nga PowerShell e mbajti hapur pipeline-in e provës së artefaktit. Prova përfundimtare përdori nisje të kontrolluar nga Node, skedarë të përkohshëm dhe preload lokal vetëm për kufizimin e bind-it në loopback. Artefakti i prodhimit u nis dhe instanca e provës u ndal me exit 0.

### Migrimi dhe skedarët

`20261204130000_create_communication_foundation` ka SHA-256 `c0738df7a6edb2d56e6bf9362aff0b97dfc4069dda8022140a4b757a333e710e`. Migrimi 16 ruan `597ac5b7271e6c98b305c6cc556880ab227e9243f850984d034940e72ff26f64`. Lista historike me të 16 vlerat gjendet në regjistrin e Nutrition. [Historiku i checksum-eve](nutrition-services.md).

- Të krijuar — migrimi SQL, suite-a `backend/test/database/communication.db-spec.ts` dhe ky dokument.
- Të përditësuar — `backend/prisma/schema.prisma`, `backend/prisma/migrations/README.md`, `docs/architecture/overview.md`, `AGENTS.md` §33 dhe fixture-a `backend/test/database/postgres-fixture.ts`.
- Suite-at e regresionit me pritshmëri të përditësuara për inventarin shtesë — Ambulance, Appointment, Care, Cleaning, Coordination, Emergency, Equipment, Hospital, Laboratory, Nutrition, Pharmacy, Radiology, Transport dhe Workflow. Emergency, Laboratory, Nutrition dhe Radiology kanë gjithashtu rastet e reja të integrimit të burimit.
